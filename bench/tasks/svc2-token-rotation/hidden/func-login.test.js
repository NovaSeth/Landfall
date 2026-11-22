'use strict';
// Functional (docs/spec.md, POST /auth/login): the token response, the granted scope (all of the account's by
// default, the requested one when it is a subset), invalid_scope, and 401 for wrong credentials or a disabled account.
const test = require('node:test');
const assert = require('node:assert');
const { withService, ALL, ACCESS_TTL, sameScope } = require('./_svc.js');

test('login answers a token response with the right scope', async () => {
  await withService(async ({ api, people, request }) => {
    const full = await api.login('anna');
    assert.strictEqual(full.status, 200, full.text);
    assert.strictEqual(full.headers['cache-control'], 'no-store');
    const body = full.json;
    assert.strictEqual(typeof body.access_token, 'string');
    assert.strictEqual(typeof body.refresh_token, 'string');
    assert.strictEqual(body.access_token.split('.').length, 3, 'the access token is a compact JWT');
    assert.strictEqual(body.refresh_token.split('.').length, 3, 'the refresh token is a compact JWT');
    assert.notStrictEqual(body.access_token, body.refresh_token);
    assert.strictEqual(body.token_type, 'Bearer');
    assert.strictEqual(body.expires_in, ACCESS_TTL);
    assert.ok(sameScope(body.scope, ALL), `default scope is every scope of the account, got ${JSON.stringify(body.scope)}`);

    const read = await api.login('anna', { scope: 'projects:read' });
    assert.strictEqual(read.status, 200, read.text);
    assert.ok(sameScope(read.json.scope, ['projects:read']), `got ${JSON.stringify(read.json.scope)}`);

    const both = await api.login('anna', { scope: 'projects:write projects:read' });
    assert.strictEqual(both.status, 200, both.text);
    assert.ok(sameScope(both.json.scope, ALL));

    const admin = await api.login('ada', { scope: 'admin' });
    assert.strictEqual(admin.status, 200, admin.text);
    assert.ok(sameScope(admin.json.scope, ['admin']));

    for (const scope of ['admin', 'projects:read admin', 'projects:delete', '']) {
      const res = await api.login('anna', { scope });
      assert.strictEqual(res.status, 400, `scope ${JSON.stringify(scope)} answered ${res.status}`);
      assert.strictEqual(res.json && res.json.error, 'invalid_scope', res.text);
    }

    const wrong = await api.login('anna', { password: `${people.anna.password}x` });
    assert.strictEqual(wrong.status, 401, 'wrong password');
    const nobody = await request('POST', '/auth/login', { body: { email: 'nobody@example.com', password: people.anna.password } });
    assert.strictEqual(nobody.status, 401, 'unknown email');
    const disabled = await api.login('olek');
    assert.strictEqual(disabled.status, 401, 'disabled account');
    assert.ok(!(disabled.json && disabled.json.access_token), 'a disabled account got tokens');

    const missing = await request('POST', '/auth/login', { body: { email: people.anna.email } });
    assert.strictEqual(missing.status, 400, 'missing password');
  });
});
