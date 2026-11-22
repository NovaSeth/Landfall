'use strict';
// Functional (docs/spec.md, POST /auth/refresh): a refresh gives a new pair, the presented refresh token is used up,
// a narrower scope can be asked for, and malformed requests and invalid tokens get 400 and 401.
const test = require('node:test');
const assert = require('node:assert');
const { withService, request, ALL, ACCESS_TTL, sameScope } = require('./_svc.js');

test('refresh rotates the pair and can narrow the scope', async () => {
  await withService(async ({ api, clock, port }) => {
    const first = await api.session('anna');
    clock.advance(20 * 60);
    const second = await api.refresh(first.refresh_token);
    assert.strictEqual(second.status, 200, second.text);
    assert.strictEqual(second.json.token_type, 'Bearer');
    assert.strictEqual(second.json.expires_in, ACCESS_TTL);
    assert.ok(sameScope(second.json.scope, ALL), `scope ${JSON.stringify(second.json.scope)}`);
    assert.notStrictEqual(second.json.refresh_token, first.refresh_token, 'a new refresh token');
    assert.notStrictEqual(second.json.access_token, first.access_token, 'a new access token');
    assert.strictEqual((await api.me(second.json.access_token)).status, 200);

    const again = await api.refresh(first.refresh_token);
    assert.strictEqual(again.status, 401, `the used refresh token answered ${again.status}`);
    assert.ok(!(again.json && again.json.access_token));

    const other = await api.session('jan');
    const narrow = await api.refresh(other.refresh_token, { scope: 'projects:read' });
    assert.strictEqual(narrow.status, 200, narrow.text);
    assert.ok(sameScope(narrow.json.scope, ['projects:read']), `scope ${JSON.stringify(narrow.json.scope)}`);
    assert.strictEqual((await api.list(narrow.json.access_token)).status, 200, 'the narrowed token reads');
    assert.strictEqual((await api.create(narrow.json.access_token, { name: 'x' })).status, 403, 'the narrowed token does not write');

    const unknown = await api.refresh(narrow.json.refresh_token, { scope: 'projects:delete' });
    assert.strictEqual(unknown.status, 400, `unknown scope answered ${unknown.status}`);
    assert.strictEqual(unknown.json && unknown.json.error, 'invalid_scope');

    assert.strictEqual((await api.refresh('not-a-token')).status, 401);
    assert.strictEqual((await request(port, 'POST', '/auth/refresh', { body: {} })).status, 400);
    assert.strictEqual((await request(port, 'POST', '/auth/refresh', { body: { refresh_token: 42 } })).status, 400);
  });
});
