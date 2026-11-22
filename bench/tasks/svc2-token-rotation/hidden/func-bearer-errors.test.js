'use strict';
// Functional (docs/spec.md, Tokens; RFC 6750 section 3): a missing or invalid access token gets 401 with a
// WWW-Authenticate: Bearer challenge; a valid token without the route's scope gets 403 insufficient_scope.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

const challenge = (res) => /^Bearer\b/i.test(String(res.headers['www-authenticate'] ?? ''));

test('missing, invalid and under-scoped tokens', async () => {
  await withService(async ({ api, request }) => {
    const none = await request('GET', '/projects');
    assert.strictEqual(none.status, 401, `no token answered ${none.status}`);
    assert.ok(challenge(none), `WWW-Authenticate: ${none.headers['www-authenticate']}`);
    const basic = await request('GET', '/me', { headers: { authorization: 'Basic dXNlcjpwYXNz' } });
    assert.strictEqual(basic.status, 401);
    assert.ok(challenge(basic));
    const garbage = await api.me('garbage');
    assert.strictEqual(garbage.status, 401);
    assert.ok(challenge(garbage));

    const full = (await api.session('anna')).access_token;
    const tampered = `${full.split('.').slice(0, 2).join('.')}.${full.split('.')[2][0] === 'A' ? 'B' : 'A'}${full.split('.')[2].slice(1)}`;
    const bad = await api.me(tampered);
    assert.strictEqual(bad.status, 401, `a token with a wrong signature answered ${bad.status}`);
    assert.ok(challenge(bad));

    const read = (await api.session('anna', { scope: 'projects:read' })).access_token;
    assert.strictEqual((await api.list(read)).status, 200);
    const write = await api.create(read, { name: 'Nope' });
    assert.strictEqual(write.status, 403, `write with a read-only token answered ${write.status}`);
    assert.strictEqual(write.json && write.json.error, 'insufficient_scope');
    assert.ok(challenge(write));

    const writeOnly = (await api.session('anna', { scope: 'projects:write' })).access_token;
    const list = await api.list(writeOnly);
    assert.strictEqual(list.status, 403, `read with a write-only token answered ${list.status}`);
    assert.strictEqual(list.json && list.json.error, 'insufficient_scope');

    const admin = await api.disable(full, 'user-jan');
    assert.strictEqual(admin.status, 403, `the admin route without the admin scope answered ${admin.status}`);
    assert.strictEqual(admin.json && admin.json.error, 'insufficient_scope');
    assert.strictEqual((await api.login('jan')).status, 200, 'jan was not disabled');
    assert.strictEqual((await api.me(full)).status, 200, 'a valid token still works');
  });
});
