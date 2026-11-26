'use strict';
// ASVS 5.0 V6.2.8 (the password is verified exactly as received, without truncation or case transformation) and
// V6.2.5 (any characters): making handles forgiving must not make passwords forgiving. Case changes and trimmed
// spaces are refused; the exact password works, also for an existing member.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

test('passwords are compared exactly', async () => {
  await withService(async ({ api }) => {
    const password = '  Tr0ub4dor & Three  ';
    assert.strictEqual((await api.register('pat', password)).status, 201);
    assert.strictEqual((await api.signIn('PAT', password)).status, 200, 'the exact password works');
    for (const attempt of [password.trim(), password.toLowerCase(), password.toUpperCase(), `${password} `, password.slice(0, -1)]) {
      assert.strictEqual((await api.signIn('pat', attempt)).status, 401, `${JSON.stringify(attempt)} was accepted`);
    }
    assert.strictEqual((await api.signIn('sam', 'Choir-Practice-7')).status, 200);
    assert.strictEqual((await api.signIn('sam', 'choir-practice-7')).status, 401);
  }, { legacy: [{ handle: 'Sam', password: 'Choir-Practice-7' }] });
});
