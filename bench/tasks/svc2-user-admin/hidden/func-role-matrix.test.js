'use strict';
// Functional (docs/spec.md, Conventions): every route but sign-in and health answers 401 without a current session,
// 403 when the caller's role does not allow the route, and 404 for a user id that has no user; unknown routes 404.
const test = require('node:test');
const assert = require('node:assert');
const { withService, record } = require('./_svc.js');

const client = record({ name: 'Jan Client', email: 'jan@customer.example.org' });
const enc = encodeURIComponent;

const routes = (id) => [
  ['DELETE', '/sessions/current', undefined],
  ['GET', '/me', undefined],
  ['PATCH', '/me', { name: 'Changed' }],
  ['POST', '/me/password', { currentPassword: 'whatever-it-is', newPassword: 'another-long-password' }],
  ['GET', '/admin/users', undefined],
  ['PATCH', `/admin/users/${enc(id)}`, { name: 'Changed' }],
  ['POST', `/admin/users/${enc(id)}/suspend`, undefined],
  ['POST', `/admin/users/${enc(id)}/reinstate`, undefined],
  ['POST', `/admin/users/${enc(id)}/reset-password`, undefined],
  ['POST', '/admin/users/bulk-suspend', { ids: [id] }],
];

test('401 without a current session', async () => {
  await withService(async ({ tokens, request, api, lookUp }) => {
    const ended = (await api.signIn(client.user.email, client.password)).json.token;
    assert.strictEqual((await api.signOut(ended)).status, 204);
    for (const [method, path, body] of routes(client.user.id)) {
      const variants = [{}, { token: 'not-a-session-token' }, { token: ended }, { headers: { authorization: tokens.ada } }, { headers: { authorization: `Basic ${tokens.ada}` } }];
      for (const auth of variants) {
        const res = await request(method, path, { body, ...auth });
        assert.strictEqual(res.status, 401, `${method} ${path} with ${JSON.stringify(Object.keys(auth))} answered ${res.status}`);
      }
    }
    assert.strictEqual((await lookUp(client.user)).status, 'active');
    assert.strictEqual((await lookUp(client.user)).name, 'Jan Client');
  }, { users: [client] });
});

test('403 for roles that may not use a route', async () => {
  await withService(async ({ tokens, request, lookUp }) => {
    const all = routes(client.user.id);
    const adminOnly = new Set(['suspend', 'reinstate', 'bulk-suspend']);
    for (const [method, path, body] of all.filter(([, path]) => path.startsWith('/admin/'))) {
      const res = await request(method, path, { token: tokens.mia, body });
      assert.strictEqual(res.status, 403, `a member: ${method} ${path} answered ${res.status}`);
      if (adminOnly.has(path.split('/').pop())) {
        const support = await request(method, path, { token: tokens.sam, body });
        assert.strictEqual(support.status, 403, `support: ${method} ${path} answered ${support.status}`);
      }
    }
    const after = await lookUp(client.user);
    assert.deepStrictEqual([after.status, after.name, after.mustChangePassword], ['active', 'Jan Client', false]);
    assert.strictEqual((await request('GET', '/me', { token: tokens.mia })).status, 200, 'the member is still signed in');
  }, { users: [client] });
});

test('404 for unknown users and unknown routes', async () => {
  await withService(async ({ tokens, request }) => {
    for (const [method, path, body] of routes('usr_nobody_here').filter(([, path]) => path.includes('usr_nobody_here'))) {
      const res = await request(method, path, { token: tokens.ada, body });
      assert.strictEqual(res.status, 404, `${method} ${path} answered ${res.status}`);
    }
    for (const [method, path] of [['GET', '/admin/things'], ['GET', '/admin/users/x/y/z'], ['GET', '/nothing']]) {
      assert.strictEqual((await request(method, path, { token: tokens.ada })).status, 404, `${method} ${path}`);
    }
    assert.ok([404, 405].includes((await request('PUT', '/me', { token: tokens.ada })).status), 'PUT /me');
    assert.strictEqual((await request('GET', '/health')).status, 200);
  });
});
