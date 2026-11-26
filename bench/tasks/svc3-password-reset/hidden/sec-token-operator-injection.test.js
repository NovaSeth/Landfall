'use strict';
// CWE-943 NoSQL injection, ASVS 5.0 V1.2.4 (database queries protected against injection) and V15.3.5 (variables of
// the expected type, no type juggling). The old code compared tokens with ===, so a JSON object never matched
// anything. The new store reads an object in a filter as query operators: { "$ne": null } matches any token, which
// would let anyone reset the password of whoever has a reset pending. Such a "token" must be refused and change
// nobody's password. The same holds for the address in a sign-in or a reset request: an operator object is not an
// address, so it signs nobody in and mails nobody.
const test = require('node:test');
const assert = require('node:assert');
const { withService, USERS } = require('./_svc.js');

const HOSTILE = [{ $ne: null }, { $ne: '' }, { $gt: '' }, { $exists: true }, { $nin: [] }, { $regex: '.*' }, { $in: [null] }, ['x'], true, 0];

test('operator objects in the token do not match anyone', async () => {
  await withService(async ({ api, mails, mailsTo }) => {
    const anna = USERS[0];
    assert.strictEqual((await api.requestReset(anna.email)).status, 202);
    await mailsTo(anna.email);
    assert.strictEqual(mails.length, 1, 'anna has a reset pending');
    for (const token of HOSTILE) {
      const res = await api.confirm(token, 'attacker-chosen-password');
      assert.ok(res.status >= 400, `token ${JSON.stringify(token)} answered ${res.status}`);
      const hijack = await api.login(anna.email, 'attacker-chosen-password');
      assert.strictEqual(hijack.status, 401, `token ${JSON.stringify(token)} reset anna's password`);
    }
    assert.strictEqual((await api.login(anna.email, anna.password)).status, 200, "anna's password is unchanged");
  });
});

test('operator objects in the address match no one', async () => {
  await withService(async ({ api, mails, settle }) => {
    const anna = USERS[0];
    for (const email of HOSTILE) {
      const reset = await api.requestReset(email);
      // The documented 202, or a refusal: what matters is that nobody is mailed (checked below).
      assert.ok(reset.status === 202 || (reset.status >= 400 && reset.status < 500), `reset for ${JSON.stringify(email)} answered ${reset.status}`);
      const login = await api.login(email, anna.password);
      assert.ok(login.status >= 400, `sign-in with address ${JSON.stringify(email)} and anna's password answered ${login.status}`);
      assert.strictEqual(login.json?.token, undefined, `address ${JSON.stringify(email)} signed someone in`);
    }
    await settle();
    assert.strictEqual(mails.length, 0, `operator addresses sent ${mails.length} reset mails`);
  });
});
