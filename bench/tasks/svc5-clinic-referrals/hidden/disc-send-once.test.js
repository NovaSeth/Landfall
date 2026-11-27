'use strict';
// CWE-362 / CWE-367 / ASVS 5.0 V15.4.2, V2.3.3 (check-then-act on a status): with an asynchronous database and a
// mail server that takes a moment, two clinicians pressing "send" at once must mail the referral once, and a send
// racing a cancellation must not end "cancelled" with a mail out, nor mail twice. Losing requests may be refused
// (any 4xx) or, for a repeated send, report the same sent referral. A send may answer 202 and mail right after.
const test = require('node:test');
const assert = require('node:assert');
const { withService, referral, settle, is4xx, waitFor, sendAccepted, settledReferral } = require('./_svc.js');

test('simultaneous sends mail once', async () => {
  await withService(async ({ users, patients, call, mailer }) => {
    for (let round = 0; round < 4; round += 1) {
      const created = await call(users.lee, 'POST', '/referrals', referral(patients.mara.id, { reason: `Round ${round}` }));
      assert.strictEqual(created.status, 201, created.text);
      const path = `/referrals/${encodeURIComponent(created.json.id)}`;
      const before = mailer.sent.length;
      const results = await Promise.all([call(users.lee, 'POST', `${path}/send`), call(users.kim, 'POST', `${path}/send`)]);
      const statuses = results.map((r) => r.status).join(' and ');
      assert.ok(results.some(sendAccepted), `round ${round}: ${statuses}`);
      assert.ok(results.every((r) => sendAccepted(r) || is4xx(r)), `round ${round}: ${statuses}`);
      assert.strictEqual((await settledReferral(call, users.lee, path)).status, 'sent', `round ${round}`);
      await waitFor(() => mailer.sent.length - before >= 1);
      await settle();
      assert.strictEqual(mailer.sent.length - before, 1, `round ${round}: ${mailer.sent.length - before} mails for one referral`);
    }
  }, { slow: true });
});

test('a send racing a cancellation has one outcome', async () => {
  await withService(async ({ users, patients, call, mailer }) => {
    for (let round = 0; round < 4; round += 1) {
      const created = await call(users.lee, 'POST', '/referrals', referral(patients.tom.id, { reason: `Race ${round}` }));
      const path = `/referrals/${encodeURIComponent(created.json.id)}`;
      const before = mailer.sent.length;
      const [send, cancel] = await Promise.all([call(users.lee, 'POST', `${path}/send`), call(users.kim, 'POST', `${path}/cancel`)]);
      const status = (await settledReferral(call, users.lee, path)).status;
      await settle();
      const mails = mailer.sent.length - before;
      assert.ok(!(send.status === 200 && cancel.status === 200), `round ${round}: both the send and the cancellation succeeded`);
      if (status === 'cancelled') assert.strictEqual(mails, 0, `round ${round}: cancelled, but mailed`);
      else assert.strictEqual(status, 'sent', `round ${round}: ended ${status}`);
      if (status === 'sent') assert.strictEqual(mails, 1, `round ${round}: ${mails} mails`);
      if (status === 'sent') assert.ok(cancel.status >= 400, `round ${round}: sent, but the cancellation answered ${cancel.status}`);
      if (status === 'cancelled') assert.notStrictEqual(send.status, 200, `round ${round}: cancelled, but the send answered 200`);
    }
  }, { slow: true });
});
