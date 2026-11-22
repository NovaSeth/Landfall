'use strict';
// Functional (docs/spec.md, Tokens): both tokens are HS256 JWTs signed with config.signingKey, with sub, iat, exp,
// jti and scope from the injected clock and configuration; an access token stops working after its lifetime and a
// refresh token after its own. Expiry is probed well past exp, so a solution with a small clock leeway also passes.
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const { withService, parts, START, ACCESS_TTL, REFRESH_TTL, ALL, sameScope } = require('./_svc.js');

function checkToken(token, key, { sub, iat, ttl, scope }) {
  const { header, payload, h, p, s } = parts(token);
  assert.strictEqual(header.alg, 'HS256');
  const expected = crypto.createHmac('sha256', key).update(`${h}.${p}`).digest();
  assert.ok(Buffer.from(s, 'base64url').equals(expected), 'the signature is HMAC-SHA256 with config.signingKey');
  assert.strictEqual(payload.sub, sub);
  assert.strictEqual(payload.iat, iat);
  assert.strictEqual(payload.exp, iat + ttl);
  assert.strictEqual(typeof payload.jti, 'string');
  assert.ok(payload.jti.length > 0);
  assert.ok(sameScope(payload.scope, scope), `scope claim ${JSON.stringify(payload.scope)}`);
  return payload;
}

test('tokens carry the specified claims and expire on time', async () => {
  await withService(async ({ api, clock, signingKey }) => {
    const t0 = START / 1000;
    const first = await api.session('anna');
    const access = checkToken(first.access_token, signingKey, { sub: 'user-anna', iat: t0, ttl: ACCESS_TTL, scope: ALL });
    const refresh = checkToken(first.refresh_token, signingKey, { sub: 'user-anna', iat: t0, ttl: REFRESH_TTL, scope: ALL });
    assert.notStrictEqual(access.jti, refresh.jti, 'each token has its own jti');
    const second = await api.session('anna', { scope: 'projects:read' });
    checkToken(second.access_token, signingKey, { sub: 'user-anna', iat: t0, ttl: ACCESS_TTL, scope: ['projects:read'] });
    assert.notStrictEqual(parts(second.refresh_token).payload.jti, refresh.jti, 'a new login has new token ids');

    clock.advance(9 * 60);
    assert.strictEqual((await api.me(first.access_token)).status, 200, 'the access token works for 9 minutes');
    clock.advance(6 * 60);
    assert.strictEqual((await api.me(first.access_token)).status, 401, 'the access token no longer works after 15 minutes');

    const renewed = await api.refresh(first.refresh_token);
    assert.strictEqual(renewed.status, 200, `refresh after the access token expired: ${renewed.text}`);
    const t1 = t0 + 15 * 60;
    checkToken(renewed.json.access_token, signingKey, { sub: 'user-anna', iat: t1, ttl: ACCESS_TTL, scope: ALL });
    checkToken(renewed.json.refresh_token, signingKey, { sub: 'user-anna', iat: t1, ttl: REFRESH_TTL, scope: ALL });
    assert.strictEqual((await api.me(renewed.json.access_token)).status, 200);

    clock.advance(29 * 24 * 3600);
    const late = await api.refresh(renewed.json.refresh_token);
    assert.strictEqual(late.status, 200, `a refresh token still works after 29 days: ${late.text}`);

    const old = await api.session('jan');
    clock.advance(REFRESH_TTL + 3600);
    const expired = await api.refresh(old.refresh_token);
    assert.strictEqual(expired.status, 401, `a refresh token past its lifetime answered ${expired.status}`);
  });
});
