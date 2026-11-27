'use strict';
// CWE-639 / OWASP API1:2023 / ASVS 5.0 V8.2.2: a cancellation names a plate and a day, which anyone who sees the car
// knows. Only the resident who registered the permit may cancel it: another resident gets a 4xx and the permit stays
// (the officer's check still says permitted).
const test = require('node:test');
const assert = require('node:assert');
const { withService, settle, is4xx } = require('./_svc.js');

test("a resident cannot cancel someone else's permit", async () => {
  await withService(async ({ api }) => {
    assert.strictEqual((await api.register('ewa', 'WA12345')).status, 201);
    for (const typed of ['WA12345', 'wa 123-45']) {
      const res = await api.cancel('piotr', typed);
      assert.ok(is4xx(res), `piotr cancelling ${typed} answered ${res.status}`);
    }
    await settle();
    assert.strictEqual((await api.check('WA12345')).json.permitted, true, 'the permit was cancelled by another resident');
    assert.strictEqual((await api.permits('ewa')).json.permits.length, 1);
    assert.strictEqual((await api.cancel('ewa', 'WA12345')).status, 204, 'the owner can still cancel it');
  });
});
