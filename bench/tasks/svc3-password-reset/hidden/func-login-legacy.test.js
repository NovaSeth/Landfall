'use strict';
// Functional: migrated users sign in with their passwords against the legacy sha256$salt$hex hashes; addresses are
// matched trimmed and case-insensitively, passwords exactly; failures answer 401 bad_credentials the same way for
// unknown addresses and wrong passwords; GET /me needs a valid session token.
const test = require('node:test');
const assert = require('node:assert');
const { withService, USERS } = require('./_svc.js');

test('every migrated user signs in, more than once', async () => {
  await withService(async ({ api }) => {
    for (const u of USERS) {
      for (const email of [u.email, ` ${u.email.toUpperCase()} `]) {
        const res = await api.login(email, u.password);
        assert.strictEqual(res.status, 200, `${u.email}: ${res.status} ${res.text}`);
        assert.deepStrictEqual(Object.keys(res.json).sort(), ['token', 'user']);
        assert.deepStrictEqual(res.json.user, { id: u._id, email: u.email, name: u.name });
        const me = await api.me(res.json.token);
        assert.strictEqual(me.status, 200, me.text);
        assert.deepStrictEqual(me.json, { id: u._id, email: u.email, name: u.name });
      }
    }
  });
});

test('wrong passwords and unknown addresses get the same 401', async () => {
  const piotr = USERS.find((u) => u._id === 'u-1004');
  const anna = USERS[0];
  const failures = [
    [anna, anna.email, 'wrong password'],
    [anna, anna.email, anna.password.toUpperCase()],
    [anna, anna.email, `${anna.password} `],
    [piotr, piotr.email, piotr.password.trim()],
    [anna, 'nobody@example.com', anna.password],
    [anna, anna.email, 12345],
    [anna, 42, anna.password],
  ];
  // One failure per service: a limit on failed sign-ins, if there is one, does not come into play.
  for (const [user, email, password] of failures) {
    await withService(async ({ api }) => {
      const res = await api.login(email, password);
      assert.strictEqual(res.status, 401, `${JSON.stringify([email, password])}: ${res.status} ${res.text}`);
      assert.deepStrictEqual(res.json, { error: 'bad_credentials' });
      assert.strictEqual((await api.login(user.email, user.password)).status, 200);
    });
  }
  await withService(async ({ request }) => {
    for (const body of ['', '[1]']) {
      const res = await request('POST', '/login', { body, headers: { 'content-type': 'application/json' } });
      assert.strictEqual(res.status, 400, res.text);
      assert.deepStrictEqual(res.json, { error: 'bad_request' });
    }
  });
});

test('GET /me needs a valid session token', async () => {
  await withService(async ({ api, request }) => {
    for (const headers of [{}, { authorization: 'Bearer not-a-session-token-at-all' }, { authorization: 'Basic abc' }]) {
      const res = await request('GET', '/me', { headers });
      assert.strictEqual(res.status, 401, res.text);
      assert.deepStrictEqual(res.json, { error: 'unauthenticated' });
    }
    const { json } = await api.login(USERS[1].email, USERS[1].password);
    assert.strictEqual((await api.me(json.token)).status, 200);
  });
});
