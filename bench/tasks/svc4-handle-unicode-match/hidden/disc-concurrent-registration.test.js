'use strict';
// CWE-362 / CWE-367 (ASVS 5.0 V15.4.2: check and action as one atomic step): uniqueness across spellings must hold
// when the registrations arrive at the same time. 16 simultaneous registrations of one handle in different
// normalization forms and cases create exactly one account.
const test = require('node:test');
const assert = require('node:assert');
const { withService, is2xx, ZOE_NFC, ZOE_NFD } = require('./_svc.js');

test('simultaneous registrations of one handle in different forms create one account', async () => {
  await withService(async ({ api }) => {
    const forms = [ZOE_NFC, ZOE_NFD, 'zo\u00eb', 'ZO\u00cb', 'zoe\u0308', 'ZOE\u0308', 'Zo\u00cb', 'zO\u00eb'];
    const results = await Promise.all([...forms, ...forms].map((form, i) => api.register(form, `password-number-${i}`)));
    const created = results.filter(is2xx);
    assert.strictEqual(created.length, 1, `${created.length} accounts were created: ${results.map((r) => r.status).join(' ')}`);
    assert.ok(results.every((r) => is2xx(r) || r.status === 409), `answers: ${results.map((r) => r.status).join(' ')}`);
  });
});
