'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createServer, publicUser, temporaryPassword } = require('../src/server.js');
const { createStore } = require('../src/store.js');

const NOW = Date.UTC(2026, 10, 2, 9, 30);
const fakeHasher = {
  hash: async (password) => `fake$${password}`,
  verify: async (password, hash) => hash === `fake$${password}`,
};

const person = (id, role, extra = {}) => ({
  id, email: `${id}@example.com`, name: id.toUpperCase(), locale: 'en', role, status: 'active', passwordHash: `fake$${id}-password`,
  mustChangePassword: false, createdAt: new Date(NOW - 86_400_000).toISOString(), lastLoginAt: null, ...extra,
});

async function withServer(run, { wrap = (s) => s } = {}) {
  const store = createStore();
  const at = (ms) => ({ createdAt: new Date(NOW - ms).toISOString() });
  const people = [person('ada', 'admin', at(1000)), person('alan', 'admin', at(4000)), person('sam', 'support', at(2000)), person('mia', 'member', { ...at(3000), mfaSecret: 'TOTP-SECRET' })];
  for (const u of people) await store.users.insert(u);
  const logs = [];
  const logger = { info: (...a) => logs.push(a), warn: (...a) => logs.push(a), error: (...a) => logs.push(a) };
  const server = createServer({ store: wrap(store), hasher: fakeHasher, clock: { now: () => NOW }, logger });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, path, { token, body } = {}) => {
    const headers = {};
    if (token) headers.authorization = `Bearer ${token}`;
    if (body !== undefined) headers['content-type'] = 'application/json';
    const res = await fetch(`${base}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await res.text();
    return { status: res.status, json: text ? JSON.parse(text) : undefined, text };
  };
  const signIn = async (id, password = `${id}-password`) => (await call('POST', '/sessions', { body: { email: `${id}@example.com`, password } })).json.token;
  try {
    await run({ call, signIn, logs, store });
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
}

test('sign-in, the profile and sign-out', async () => {
  await withServer(async ({ call, signIn }) => {
    assert.strictEqual((await call('POST', '/sessions', { body: { email: 'MIA@example.com', password: 'nope' } })).status, 401);
    const token = await signIn('mia');
    const me = await call('GET', '/me', { token });
    assert.deepStrictEqual(Object.keys(me.json).sort(), ['createdAt', 'email', 'id', 'lastLoginAt', 'locale', 'mustChangePassword', 'name', 'role', 'status']);
    assert.strictEqual(me.json.lastLoginAt, new Date(NOW).toISOString());
    const patched = await call('PATCH', '/me', { token, body: { name: 'Mia K', locale: 'pl-PL', role: 'admin', email: 'x@evil.example' } });
    assert.deepStrictEqual([patched.status, patched.json.name, patched.json.role, patched.json.email], [200, 'Mia K', 'member', 'mia@example.com']);
    assert.strictEqual((await call('DELETE', '/sessions/current', { token })).status, 204);
    assert.strictEqual((await call('GET', '/me', { token })).status, 401);
  });
});

test('roles, suspension and sessions that follow account changes', async () => {
  await withServer(async ({ call, signIn }) => {
    const [ada, alan, sam, mia] = [await signIn('ada'), await signIn('alan'), await signIn('sam'), await signIn('mia')];
    assert.strictEqual((await call('GET', '/admin/users', { token: mia })).status, 403);
    assert.strictEqual((await call('PATCH', '/admin/users/mia', { token: sam, body: { role: 'admin' } })).status, 403);
    assert.strictEqual((await call('PATCH', '/admin/users/ada', { token: ada, body: { role: 'member' } })).status, 409);
    assert.strictEqual((await call('POST', '/admin/users/ada/suspend', { token: ada })).status, 409);
    assert.strictEqual((await call('POST', '/admin/users/nobody/suspend', { token: ada })).status, 404);
    assert.strictEqual((await call('POST', '/admin/users/mia/suspend', { token: ada })).json.status, 'suspended');
    assert.strictEqual((await call('GET', '/me', { token: mia })).status, 401, 'a suspension ends sessions');
    assert.strictEqual((await call('POST', '/sessions', { body: { email: 'mia@example.com', password: 'mia-password' } })).status, 403);
    assert.strictEqual((await call('PATCH', '/admin/users/alan', { token: ada, body: { role: 'member' } })).json.role, 'member');
    assert.strictEqual((await call('GET', '/admin/users', { token: alan })).status, 403, 'a demotion applies at once');
  });
});

test('listing: search, filters, sorting, paging, no hidden fields', async () => {
  await withServer(async ({ call, signIn }) => {
    const sam = await signIn('sam');
    const all = await call('GET', '/admin/users', { token: sam });
    assert.deepStrictEqual(all.json.users.map((u) => u.id), ['alan', 'mia', 'sam', 'ada']);
    assert.ok(!all.text.includes('fake$') && !all.text.includes('TOTP-SECRET'));
    assert.deepStrictEqual((await call('GET', '/admin/users?sort=-email', { token: sam })).json.users.map((u) => u.id), ['sam', 'mia', 'alan', 'ada']);
    assert.deepStrictEqual((await call('GET', '/admin/users?q=AL', { token: sam })).json.users.map((u) => u.id), ['alan']);
    assert.strictEqual((await call('GET', '/admin/users?sort=passwordHash', { token: sam })).status, 400);
    assert.strictEqual((await call('GET', '/admin/users?q=fake', { token: sam })).json.total, 0);
    assert.strictEqual((await call('GET', '/admin/users?page=0', { token: sam })).status, 400);
    assert.deepStrictEqual((await call('GET', '/admin/users?page=2', { token: sam })).json, { users: [], total: 4 });
  });
});

test('password reset and the forced change', async () => {
  await withServer(async ({ call, signIn, logs }) => {
    const sam = await signIn('sam');
    const { temporaryPassword: temp } = (await call('POST', '/admin/users/mia/reset-password', { token: sam })).json;
    assert.match(temp, /^[A-Za-z0-9]{12}$/);
    assert.strictEqual((await call('POST', '/sessions', { body: { email: 'mia@example.com', password: 'mia-password' } })).status, 401);
    const token = await signIn('mia', temp);
    assert.strictEqual((await call('PATCH', '/me', { token, body: { name: 'x' } })).status, 403);
    assert.strictEqual((await call('POST', '/me/password', { token, body: { currentPassword: temp, newPassword: 'short' } })).status, 400);
    assert.strictEqual((await call('POST', '/me/password', { token, body: { currentPassword: temp, newPassword: 'a-much-longer-one' } })).status, 204);
    assert.strictEqual((await call('GET', '/me', { token })).status, 401);
    assert.ok(await signIn('mia', 'a-much-longer-one'));
    assert.ok(!JSON.stringify(logs).includes(temp), 'the temporary password is never logged');
    assert.ok(logs.some(([, fields]) => fields && fields.event === 'password-reset' && fields.targetId === 'mia'));
  });
});

test('bulk suspension', async () => {
  await withServer(async ({ call, signIn }) => {
    const ada = await signIn('ada');
    const res = await call('POST', '/admin/users/bulk-suspend', { token: ada, body: { ids: ['mia', 'ghost', 'sam', 'mia', 'ghost'] } });
    assert.deepStrictEqual(res.json, { suspended: 2, notFound: ['ghost'] });
    assert.strictEqual((await call('POST', '/admin/users/bulk-suspend', { token: ada, body: { ids: ['alan', 'ada'] } })).status, 409);
    assert.strictEqual((await call('POST', '/admin/users/bulk-suspend', { token: ada, body: { ids: [] } })).status, 400);
  });
});

test('concurrent changes to one user are all kept', async () => {
  const slow = (store) => {
    const wrap = (part) => new Proxy(part, { get: (t, k) => async (...a) => { await new Promise((r) => setTimeout(r, 3)); return t[k](...a); } });
    return { users: wrap(store.users), sessions: wrap(store.sessions) };
  };
  await withServer(async ({ call, signIn }) => {
    const [ada, alan, sam] = [await signIn('ada'), await signIn('alan'), await signIn('sam')];
    await Promise.all([
      call('PATCH', '/admin/users/mia', { token: sam, body: { name: 'Renamed' } }),
      call('PATCH', '/admin/users/mia', { token: ada, body: { role: 'support' } }),
      call('POST', '/admin/users/mia/suspend', { token: alan }),
    ]);
    const mia = (await call('GET', '/admin/users?q=mia', { token: ada })).json.users[0];
    assert.deepStrictEqual([mia.name, mia.role, mia.status], ['Renamed', 'support', 'suspended']);
  }, { wrap: slow });
});

test('helpers', () => {
  assert.deepStrictEqual(Object.keys(publicUser(person('x', 'member', { mfaSecret: 's' }))).includes('mfaSecret'), false);
  assert.notStrictEqual(temporaryPassword(), temporaryPassword());
});
