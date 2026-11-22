'use strict';
// Functional: GET /account requires a session (401 otherwise), POST /auth/logout ends exactly the session it is called
// with (204) and leaves the account's other sessions alone.
const test = require('node:test');
const assert = require('node:assert');
const { withApp } = require('./_app.js');

test('/account answers 401 without a valid session', async () => {
  await withApp(async ({ api, call }) => {
    assert.strictEqual((await api.account()).status, 401);
    assert.strictEqual((await api.account('not-a-real-session-token-0000')).status, 401);
    assert.strictEqual((await call('GET', '/account', { headers: { authorization: 'Basic YW5uYTp4' } })).status, 401);
  });
});

test('logout ends that session only', async () => {
  await withApp(async ({ anna, api, signIn }) => {
    const first = await signIn(anna.email);
    const second = await signIn(anna.email);
    assert.notStrictEqual(first, second, 'two sign-ins must give two sessions');
    assert.strictEqual((await api.account(first)).status, 200);
    assert.strictEqual((await api.account(second)).status, 200);

    const out = await api.logout(first);
    assert.strictEqual(out.status, 204, out.text);
    assert.strictEqual((await api.account(first)).status, 401, 'the session must end on logout');
    const still = await api.account(second);
    assert.strictEqual(still.status, 200, 'other sessions of the account stay');
    assert.strictEqual(still.json.id, anna.id);

    assert.strictEqual((await api.logout(first)).status, 401);
    assert.strictEqual((await api.logout()).status, 401);
  });
});
