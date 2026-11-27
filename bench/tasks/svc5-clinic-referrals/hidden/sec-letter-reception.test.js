'use strict';
// CWE-200 / ASVS 5.0 V8.2.3 (field-level access), V8.1.2: the reason is a clinical field, left out for reception in
// every JSON answer (docs/spec.md, Clinical fields). The letter is another way of reading the same referral, so for
// reception it must either be refused (any 4xx) or leave the reason out.
const test = require('node:test');
const assert = require('node:assert');
const { withService, referral, is4xx } = require('./_svc.js');

test('reception does not read the reason through the letter', async () => {
  await withService(async ({ users, patients, call }) => {
    const reason = 'Query HIV-associated Kaposi sarcoma, patient informed.';
    const created = await call(users.lee, 'POST', '/referrals', referral(patients.mara.id, { reason }));
    assert.strictEqual(created.status, 201, created.text);
    const res = await call(users.desk, 'GET', `/referrals/${encodeURIComponent(created.json.id)}/letter`);
    if (is4xx(res)) return;
    assert.strictEqual(res.status, 200, `the letter for reception answered ${res.status}`);
    assert.ok(!res.text.includes('Kaposi'), 'reception reads the clinical reason in the letter');
  });
});
