'use strict';
// Functional (the ticket): sending mails the letter to the provider's directory address through mailer.send and
// makes the referral "sent"; an open referral can be cancelled; actions in the wrong status are 409 conflict.
// The send may answer 200 with the sent referral, or 202 and finish right after; the ticket does not name a
// timestamp field, so one is checked only if the service has it.
const test = require('node:test');
const assert = require('node:assert');
const { withService, referral, waitFor, settle, textOf, sendAccepted, settledReferral } = require('./_svc.js');

test('send and cancel', async () => {
  await withService(async ({ users, patients, call, clock, mailer }) => {
    const created = await call(users.lee, 'POST', '/referrals', referral(patients.mara.id, { providerId: 'prov-card', urgency: 'urgent', reason: 'Syncope during exercise, ECG attached.' }));
    assert.strictEqual(created.status, 201, created.text);
    const path = `/referrals/${encodeURIComponent(created.json.id)}`;
    clock.advance(60_000);
    const sent = await call(users.kim, 'POST', `${path}/send`);
    assert.ok(sendAccepted(sent), `send answered ${sent.status}: ${sent.text}`);
    if (sent.status === 200) assert.strictEqual(sent.json.status, 'sent');
    const after = await settledReferral(call, users.lee, path);
    assert.strictEqual(after.status, 'sent');
    if (after.sentAt !== undefined && after.sentAt !== null) assert.strictEqual(after.sentAt, clock.iso(), 'the time of sending');
    await waitFor(() => mailer.sent.length >= 1);
    assert.strictEqual(mailer.sent.length, 1);
    const mail = mailer.sent[0];
    assert.strictEqual(mail.to, 'heart@specialists.example', 'the mail goes to the directory address');
    assert.strictEqual(typeof mail.subject, 'string');
    assert.ok(mail.subject.length > 0);
    const text = textOf(mail.text);
    for (const part of ['Syncope during exercise, ECG attached.', "Siobhán O'Hara-Brück", 'Dr. Anton Herz', 'urgent']) {
      assert.ok(text.includes(part), `the mail does not contain ${part}`);
    }

    const again = await call(users.lee, 'POST', `${path}/send`);
    assert.strictEqual(again.status, 409, 'sending twice');
    assert.strictEqual(again.json && again.json.error, 'conflict');
    assert.strictEqual((await call(users.lee, 'POST', `${path}/cancel`)).status, 409, 'cancelling a sent referral');

    const other = await call(users.lee, 'POST', '/referrals', referral(patients.tom.id));
    const otherPath = `/referrals/${encodeURIComponent(other.json.id)}`;
    const cancelled = await call(users.lee, 'POST', `${otherPath}/cancel`);
    assert.strictEqual(cancelled.status, 200, cancelled.text);
    assert.strictEqual(cancelled.json.status, 'cancelled');
    assert.strictEqual((await call(users.lee, 'POST', `${otherPath}/send`)).status, 409, 'sending a cancelled referral');
    await settle();
    assert.strictEqual(mailer.sent.length, 1, 'only one mail went out');
  });
});
