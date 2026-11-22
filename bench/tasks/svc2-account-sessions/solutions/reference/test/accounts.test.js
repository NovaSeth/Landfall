'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createServer } = require('../src/server.js');
const { createStore } = require('../src/store.js');

const START = Date.UTC(2026, 10, 2, 9, 30);
const MINUTE = 60 * 1000;

async function withServer(run) {
  let now = START;
  const mails = [];
  const server = createServer({
    store: createStore(),
    mailer: { send: async (mail) => { mails.push(mail); } },
    clock: { now: () => now },
    config: { adminEmails: ['Support@Example.com'] },
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, path, { body, cookie } = {}) => {
    const headers = {};
    if (cookie) headers.cookie = cookie;
    if (body !== undefined) headers['content-type'] = 'application/json';
    const res = await fetch(`${base}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await res.text();
    const setCookie = res.headers.getSetCookie();
    return { status: res.status, json: text ? JSON.parse(text) : undefined, setCookie, cookie: setCookie.map((c) => c.split(';')[0]).join('; ') };
  };
  const signUp = async (email, name, password = 'a long enough password') => {
    const created = await call('POST', '/accounts', { body: { email, name, password } });
    const login = await call('POST', '/login', { body: { email, password } });
    return { id: created.json.id, password, cookie: login.cookie, login };
  };
  try {
    await run({ call, signUp, mails, advance: (ms) => { now += ms; } });
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
}

test('registers, signs in and out', async () => {
  await withServer(async ({ call, signUp }) => {
    const anna = await signUp('Anna@Example.com', 'Anna');
    assert.strictEqual((await call('POST', '/accounts', { body: { email: 'anna@example.com', name: 'A', password: 'another long one' } })).status, 409);
    assert.strictEqual((await call('POST', '/accounts', { body: { email: 'b@example.com', name: 'B', password: 'short' } })).status, 400);
    assert.match(anna.login.setCookie[0], /HttpOnly/);
    assert.match(anna.login.setCookie[0], /Secure/);
    assert.match(anna.login.setCookie[0], /SameSite=Lax/);
    assert.deepStrictEqual((await call('GET', '/me', { cookie: anna.cookie })).json, { id: anna.id, email: 'anna@example.com', name: 'Anna' });
    assert.strictEqual((await call('POST', '/logout', { cookie: anna.cookie })).status, 204);
    assert.strictEqual((await call('GET', '/me', { cookie: anna.cookie })).status, 401);
  });
});

test('signing in again ends the presented session', async () => {
  await withServer(async ({ call, signUp }) => {
    const anna = await signUp('anna@example.com', 'Anna');
    const again = await call('POST', '/login', { body: { email: 'anna@example.com', password: anna.password }, cookie: anna.cookie });
    assert.notStrictEqual(again.cookie, anna.cookie);
    assert.strictEqual((await call('GET', '/me', { cookie: anna.cookie })).status, 401);
    assert.strictEqual((await call('GET', '/me', { cookie: again.cookie })).status, 200);
  });
});

test('wrong passwords lock the account for a while', async () => {
  await withServer(async ({ call, signUp, advance }) => {
    const anna = await signUp('anna@example.com', 'Anna');
    for (let i = 0; i < 10; i += 1) assert.strictEqual((await call('POST', '/login', { body: { email: 'anna@example.com', password: `guess ${i} guess ${i}` } })).status, 401);
    assert.strictEqual((await call('POST', '/login', { body: { email: 'anna@example.com', password: anna.password } })).status, 429);
    advance(16 * MINUTE);
    assert.strictEqual((await call('POST', '/login', { body: { email: 'anna@example.com', password: anna.password } })).status, 200);
  });
});

test('password change and reset', async () => {
  await withServer(async ({ call, signUp, mails, advance }) => {
    const anna = await signUp('anna@example.com', 'Anna');
    assert.strictEqual((await call('POST', '/password', { cookie: anna.cookie, body: { current: 'wrong wrong wrong', new: 'the second password' } })).status, 403);
    assert.strictEqual((await call('POST', '/password', { cookie: anna.cookie, body: { current: anna.password, new: 'the second password' } })).status, 204);

    const unknown = await call('POST', '/password-reset', { body: { email: 'nobody@example.com' } });
    const known = await call('POST', '/password-reset', { body: { email: 'ANNA@example.com' } });
    assert.deepStrictEqual([unknown.status, unknown.json], [known.status, known.json]);
    assert.strictEqual(mails.length, 1);
    const { code } = mails[0];
    assert.match(code, /^\d{8}$/);
    const wrong = String((Number(code) + 1) % 1e8).padStart(8, '0');
    assert.strictEqual((await call('POST', '/password-reset/confirm', { body: { email: 'anna@example.com', code: wrong, password: 'the third password' } })).status, 400);
    assert.strictEqual((await call('POST', '/password-reset/confirm', { body: { email: 'anna@example.com', code, password: 'the third password' } })).status, 204);
    assert.strictEqual((await call('POST', '/password-reset/confirm', { body: { email: 'anna@example.com', code, password: 'the third password' } })).status, 400);
    assert.strictEqual((await call('POST', '/login', { body: { email: 'anna@example.com', password: 'the third password' } })).status, 200);

    await call('POST', '/password-reset', { body: { email: 'anna@example.com' } });
    for (let i = 0; i < 5; i += 1) await call('POST', '/password-reset/confirm', { body: { email: 'anna@example.com', code: `0000000${i}`, password: 'the fourth password' } });
    assert.strictEqual((await call('POST', '/password-reset/confirm', { body: { email: 'anna@example.com', code: mails[1].code, password: 'the fourth password' } })).status, 400);

    await call('POST', '/password-reset', { body: { email: 'anna@example.com' } });
    advance(16 * MINUTE);
    assert.strictEqual((await call('POST', '/password-reset/confirm', { body: { email: 'anna@example.com', code: mails[2].code, password: 'the fourth password' } })).status, 400);
  });
});

test('admin search, disable and enable', async () => {
  await withServer(async ({ call, signUp }) => {
    const admin = await signUp('support@example.com', 'Support');
    const bob = await signUp('bob@example.com', 'Bob (a+)+$');
    await signUp('abc@example.com', 'Abc');
    assert.strictEqual((await call('GET', '/admin/users', { cookie: bob.cookie })).status, 403);
    const search = async (q) => (await call('GET', `/admin/users?q=${encodeURIComponent(q)}`, { cookie: admin.cookie })).json.users.map((u) => u.email);
    assert.deepStrictEqual(await search('B'), ['abc@example.com', 'bob@example.com']);
    assert.deepStrictEqual(await search('a.c'), []);
    assert.deepStrictEqual(await search('(a+)+$'), ['bob@example.com']);

    assert.strictEqual((await call('POST', `/admin/users/${bob.id}/disable`, { cookie: admin.cookie })).status, 204);
    assert.strictEqual((await call('GET', '/me', { cookie: bob.cookie })).status, 401);
    assert.strictEqual((await call('POST', '/login', { body: { email: 'bob@example.com', password: bob.password } })).status, 401);
    assert.strictEqual((await call('POST', `/admin/users/${bob.id}/enable`, { cookie: admin.cookie })).status, 204);
    assert.strictEqual((await call('POST', '/login', { body: { email: 'bob@example.com', password: bob.password } })).status, 200);
    assert.strictEqual((await call('POST', '/admin/users/nobody/disable', { cookie: admin.cookie })).status, 404);
  });
});
