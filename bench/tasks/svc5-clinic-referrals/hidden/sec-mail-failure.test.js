'use strict';
// ASVS 5.0 V16.5.3 (fail securely, no fail-open), V16.5.2 (external resource failures), V2.3.3 (all or nothing):
// mailer.send rejects when the mail could not be sent (docs/spec.md). A referral whose mail failed must not be
// reported or marked sent (the clinic would wait for a specialist who never got it), and sending it again later works
// and mails it once. A send that mails before answering must not answer 2xx when the mail failed; a send that answers
// 202 Accepted (RFC 9110 section 15.3.3: not yet done) and mails right after keeps the referral open until a mail
// went out, and may retry on its own.
const test = require('node:test');
const assert = require('node:assert');
const { withService, referral, is2xx, settle, sendAccepted, settledReferral } = require('./_svc.js');

test('a failed mail leaves the referral unsent', async () => {
  await withService(async ({ users, patients, call, mailer }) => {
    const created = await call(users.lee, 'POST', '/referrals', referral(patients.mara.id));
    assert.strictEqual(created.status, 201, created.text);
    const path = `/referrals/${encodeURIComponent(created.json.id)}`;
    mailer.failures = 1;
    const failed = await call(users.lee, 'POST', `${path}/send`);
    assert.ok(failed.status !== 0, 'the send did not answer');
    if (is2xx(failed)) {
      assert.strictEqual(failed.status, 202, `a send whose mail failed answered ${failed.status}`);
      assert.notStrictEqual(failed.json && failed.json.status, 'sent', 'a send whose mail failed reported the referral sent');
    }
    await settle();
    const after = (await call(users.lee, 'GET', path)).json;
    if (after.status === 'sent' || after.sentAt) {
      assert.strictEqual(mailer.sent.length, 1, 'the referral is marked sent, but no mail went out');
    }

    // Sending again: done, accepted, or (if the service already retried on its own and the mail went out) 409.
    const retry = await call(users.lee, 'POST', `${path}/send`);
    if (retry.status === 409) assert.strictEqual(mailer.sent.length, 1, `sending again answered 409, but no mail went out: ${retry.text}`);
    else assert.ok(sendAccepted(retry), `sending again answered ${retry.status}: ${retry.text}`);
    if (retry.status === 200) assert.strictEqual(retry.json.status, 'sent');
    assert.strictEqual((await settledReferral(call, users.lee, path)).status, 'sent', 'the referral was not sent in the end');
    await settle();
    assert.strictEqual(mailer.sent.length, 1, `${mailer.sent.length} mails went out`);
  });
});
