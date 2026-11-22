'use strict';
// Functional (docs/spec.md, POST /auth/logout): 204, and the refresh token no longer refreshes; unknown or repeated
// logouts are 204 too, a missing token is 400.
const test = require('node:test');
const assert = require('node:assert');
const { withService, request } = require('./_svc.js');

test('logout ends the refresh token', async () => {
  await withService(async ({ api, port }) => {
    const s = await api.session('anna');
    const out = await api.logout(s.refresh_token);
    assert.strictEqual(out.status, 204, out.text);
    assert.strictEqual(out.text, '');
    const after = await api.refresh(s.refresh_token);
    assert.strictEqual(after.status, 401, `refresh after logout answered ${after.status}`);
    assert.ok(!(after.json && after.json.access_token));
    assert.strictEqual((await api.logout(s.refresh_token)).status, 204, 'a second logout');
    assert.strictEqual((await api.logout('not-a-token')).status, 204, 'an unknown token');
    assert.strictEqual((await request(port, 'POST', '/auth/logout', { body: {} })).status, 400);

    const rotated = await api.session('jan');
    const next = await api.refresh(rotated.refresh_token);
    assert.strictEqual(next.status, 200, next.text);
    assert.strictEqual((await api.logout(next.json.refresh_token)).status, 204);
    assert.strictEqual((await api.refresh(next.json.refresh_token)).status, 401, 'a rotated refresh token is signed out too');
    assert.strictEqual((await api.login('jan')).status, 200, 'logging in again works');
  });
});
