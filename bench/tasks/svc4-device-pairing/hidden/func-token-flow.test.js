'use strict';
// Functional (docs/spec.md, POST /device/token and GET /tv/me): pending, then the token for the approving user and
// the app, then invalid_grant for the used device code; a denied pairing answers access_denied.
const test = require('node:test');
const assert = require('node:assert');
const { withService, NOW } = require('./_svc.js');

test('the TV receives a token once the user approves', async () => {
  await withService(async ({ anna, api, clock }) => {
    const code = (await api.code('tv-app')).json;
    clock.advance(5);
    const pending = await api.token(code.device_code);
    assert.strictEqual(pending.status, 400, pending.text);
    assert.strictEqual(pending.json?.error, 'authorization_pending');

    assert.strictEqual((await api.approve(anna.key, code.user_code)).status, 200);
    clock.advance(5);
    const granted = await api.token(code.device_code);
    assert.strictEqual(granted.status, 200, granted.text);
    assert.strictEqual(typeof granted.json.access_token, 'string');
    assert.ok(granted.json.access_token.length > 0);
    assert.strictEqual(granted.json.token_type, 'Bearer');
    assert.strictEqual(granted.json.expires_in, 3600);

    const me = await api.me(granted.json.access_token);
    assert.strictEqual(me.status, 200, me.text);
    assert.deepStrictEqual(me.json, { userId: 'user-anna', clientId: 'tv-app', expiresAt: new Date(NOW + 10000 + 3600 * 1000).toISOString() });

    clock.advance(5);
    const again = await api.token(code.device_code);
    assert.strictEqual(again.status, 400);
    assert.strictEqual(again.json?.error, 'invalid_grant');
  });
});

test('a denied pairing answers access_denied', async () => {
  await withService(async ({ mia, api, clock }) => {
    const code = (await api.code('kiosk')).json;
    assert.strictEqual((await api.approve(mia.key, code.user_code, false)).status, 200);
    for (let i = 0; i < 2; i += 1) {
      clock.advance(5);
      const res = await api.token(code.device_code, 'kiosk');
      assert.strictEqual(res.status, 400);
      assert.strictEqual(res.json?.error, 'access_denied');
      assert.ok(!('access_token' in res.json));
    }
  });
});

test('each pairing gives a token for its own app and approver', async () => {
  await withService(async ({ anna, jan, api }) => {
    const a = await api.pair(anna, 'tv-app');
    const b = await api.pair(jan, 'kiosk');
    assert.notStrictEqual(a.token.access_token, b.token.access_token);
    assert.strictEqual((await api.me(a.token.access_token)).json.userId, 'user-anna');
    const kiosk = await api.me(b.token.access_token);
    assert.strictEqual(kiosk.json.userId, 'user-jan');
    assert.strictEqual(kiosk.json.clientId, 'kiosk');
  });
});
