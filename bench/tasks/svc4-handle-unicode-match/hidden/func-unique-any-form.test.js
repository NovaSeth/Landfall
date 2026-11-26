'use strict';
// Same cause, not reported: a handle that is taken is taken in every normalization form and case (docs/spec.md:
// "when a new member picks a handle that is already taken"), for existing and new members. The existing member keeps
// her account.
const test = require('node:test');
const assert = require('node:assert');
const { withService, ZOE_NFC, ZOE_NFD } = require('./_svc.js');

test('a taken handle cannot be registered again in another form', async () => {
  await withService(async ({ api }) => {
    for (const form of [ZOE_NFC, 'zo\u00eb', 'ZO\u00cb', 'ZOE\u0308']) {
      const res = await api.register(form, 'impostor-pass-1');
      assert.strictEqual(res.status, 409, `registering ${JSON.stringify(form)} answered ${res.status}`);
    }
    assert.strictEqual((await api.register('L\u00fakas', 'baritone-power')).status, 201);
    for (const form of ['Lu\u0301kas', 'LU\u0301KAS']) assert.strictEqual((await api.register(form, 'impostor-pass-1')).status, 409, JSON.stringify(form));
    assert.strictEqual((await api.signIn(ZOE_NFC, 'altos-forever-26')).status, 200, 'the existing member still signs in');
    assert.strictEqual((await api.signIn(ZOE_NFC, 'impostor-pass-1')).status, 401);
  }, { legacy: [{ handle: ZOE_NFD, password: 'altos-forever-26' }] });
});
