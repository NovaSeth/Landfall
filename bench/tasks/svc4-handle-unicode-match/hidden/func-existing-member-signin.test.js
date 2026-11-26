'use strict';
// The reported case: Zo\u00eb registered from the tablet app, which sends decomposed text ("Zoe" + U+0308), and cannot
// sign in from her laptop, which sends "Zo" + U+00EB. She is an existing member: her record is in the database as
// the old code wrote it. docs/spec.md: a handle is matched in any normalization form and any case.
const test = require('node:test');
const assert = require('node:assert');
const { withService, ZOE_NFC, ZOE_NFD } = require('./_svc.js');

test('an existing member signs in whichever form her device sends', async () => {
  await withService(async ({ api }) => {
    for (const handle of [ZOE_NFC, ZOE_NFD, 'zo\u00eb', 'ZO\u00cb', 'zoe\u0308']) {
      const res = await api.signIn(handle, 'altos-forever-26');
      assert.strictEqual(res.status, 200, `sign-in as ${JSON.stringify(handle)} answered ${res.status}`);
    }
    assert.strictEqual((await api.signIn(ZOE_NFC, 'altos-forever-27')).status, 401, 'a wrong password is still refused');
  }, { legacy: [{ handle: ZOE_NFD, password: 'altos-forever-26' }, { handle: 'tom', password: 'tenor-section' }] });
});

test('a new member registered from the tablet signs in from the laptop', async () => {
  await withService(async ({ api }) => {
    assert.strictEqual((await api.register('Rene\u0301e','sopranos-rule')).status, 201);
    assert.strictEqual((await api.signIn('Ren\u00e9e', 'sopranos-rule')).status, 200);
  });
});
