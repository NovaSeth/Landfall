'use strict';
// Functional (the ticket; docs/spec.md, Staff and roles, Clinical fields): only clinicians create, send and cancel
// referrals; reception sees referrals without the clinical reason; no token is 401.
const test = require('node:test');
const assert = require('node:assert');
const { withService, referral } = require('./_svc.js');

test('reception follows referrals up but does not see the reason', async () => {
  await withService(async ({ users, patients, call, request, mailer }) => {
    const anon = await request('GET', '/patients/x/referrals');
    assert.strictEqual(anon.status, 401);
    assert.strictEqual(anon.json && anon.json.error, 'unauthorized');

    const denied = await call(users.desk, 'POST', '/referrals', referral(patients.mara.id));
    assert.strictEqual(denied.status, 403, 'reception creates a referral');
    assert.strictEqual(denied.json && denied.json.error, 'forbidden');

    const created = await call(users.lee, 'POST', '/referrals', referral(patients.mara.id, { reason: 'Recurrent palpitations at rest.' }));
    assert.strictEqual(created.status, 201, created.text);
    const path = `/referrals/${encodeURIComponent(created.json.id)}`;

    const read = await call(users.desk, 'GET', path);
    assert.strictEqual(read.status, 200, read.text);
    assert.strictEqual(read.json.id, created.json.id);
    assert.strictEqual(read.json.status, 'open');
    assert.ok(!('reason' in read.json), 'reception sees the reason field');
    assert.ok(!read.text.includes('palpitations'), 'reception sees the clinical reason');
    const list = await call(users.desk, 'GET', `/patients/${patients.mara.id}/referrals`);
    assert.strictEqual(list.status, 200);
    assert.strictEqual(list.json.total, 1);
    assert.ok(!list.text.includes('palpitations'), 'reception sees the clinical reason in the list');

    assert.strictEqual((await call(users.desk, 'POST', `${path}/send`)).status, 403, 'reception sends');
    assert.strictEqual((await call(users.desk, 'POST', `${path}/cancel`)).status, 403, 'reception cancels');
    assert.strictEqual(mailer.attempts, 0);
    assert.strictEqual((await call(users.kim, 'GET', path)).json.status, 'open');
  });
});
