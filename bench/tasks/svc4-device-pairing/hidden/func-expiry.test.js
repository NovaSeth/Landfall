'use strict';
// Functional (docs/spec.md, Codes): a pairing expires 600 s after it was issued (at 600 s it is expired: verify and
// approve answer 404 UNKNOWN_CODE, polling answers expired_token, also when it was approved), and an access token is
// valid for 3600 s (at 3600 s /tv/me answers 401 invalid_token).
const test = require('node:test');
const assert = require('node:assert');
const { withService, NOW } = require('./_svc.js');

test('pairings expire after 600 seconds', async () => {
  await withService(async ({ anna, jan, api, clock }) => {
    const late = (await api.code('tv-app')).json;
    const approved = (await api.code('kiosk')).json;
    clock.ms = NOW + 599 * 1000;
    assert.strictEqual((await api.verify(anna.key, late.user_code)).status, 200, 'at 599 s the pairing is still valid');
    assert.strictEqual((await api.approve(jan.key, approved.user_code)).status, 200);
    clock.ms = NOW + 600 * 1000;
    const verify = await api.verify(anna.key, late.user_code);
    assert.strictEqual(verify.status, 404);
    assert.strictEqual(verify.json?.error?.code, 'UNKNOWN_CODE');
    const approve = await api.approve(anna.key, late.user_code);
    assert.strictEqual(approve.status, 404);
    assert.strictEqual(approve.json?.error?.code, 'UNKNOWN_CODE');
    for (const [code, client] of [[late, 'tv-app'], [approved, 'kiosk']]) {
      const poll = await api.token(code.device_code, client);
      assert.strictEqual(poll.status, 400);
      assert.strictEqual(poll.json?.error, 'expired_token');
    }
  });
});

test('access tokens are valid for 3600 seconds', async () => {
  await withService(async ({ anna, api, clock }) => {
    const { token } = await api.pair(anna);
    clock.advance(3599);
    assert.strictEqual((await api.me(token.access_token)).status, 200);
    clock.advance(1);
    const expired = await api.me(token.access_token);
    assert.strictEqual(expired.status, 401);
    assert.strictEqual(expired.json?.error, 'invalid_token');
  });
});
