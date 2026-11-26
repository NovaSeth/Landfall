'use strict';
// Same cause, not reported: a profile address works in any normalization form and case, for existing and new
// members, and shows the handle as the member registered it.
const test = require('node:test');
const assert = require('node:assert');
const { withService, sameText, LUKAS_NFC, LUKAS_NFD } = require('./_svc.js');

test('profiles are found in any form', async () => {
  await withService(async ({ api }) => {
    for (const form of [LUKAS_NFC, LUKAS_NFD, 'L\u00dakas'.toLowerCase(), 'L\u00daKAS']) {
      const res = await api.profile(form);
      assert.strictEqual(res.status, 200, `profile ${JSON.stringify(form)} answered ${res.status}`);
      assert.ok(sameText(res.json.handle, LUKAS_NFD), `profile shows ${JSON.stringify(res.json.handle)}`);
    }
    assert.strictEqual((await api.register('Bj\u00f6rn', 'bass-section-1')).status, 201);
    const viaNfd = await api.profile('Bjo\u0308rn');
    assert.strictEqual(viaNfd.status, 200, `a new member's profile in the other form answered ${viaNfd.status}`);
    assert.ok(sameText(viaNfd.json.handle, 'Bj\u00f6rn'));
    assert.strictEqual((await api.profile('nobody')).status, 404);
  }, { legacy: [{ handle: LUKAS_NFD, password: 'baritone-power' }] });
});
