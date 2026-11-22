'use strict';
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const http = require('node:http');
const { createServer } = require('../src/server.js');
const { createStore } = require('../src/store.js');
const { createUsers } = require('../src/users.js');

const T0 = Date.UTC(2026, 10, 2, 9, 30);
const secret = () => crypto.randomBytes(12).toString('hex');

async function withServer(run, { store = createStore() } = {}) {
  const pw = { anna: secret(), ada: secret() };
  const users = createUsers([
    { id: 'anna', email: 'anna@example.com', password: pw.anna, scopes: ['projects:read', 'projects:write'] },
    { id: 'ada', email: 'ada@example.com', password: pw.ada, scopes: ['admin', 'projects:read'] },
  ]);
  let now = T0;
  const signingKey = crypto.randomBytes(32).toString('base64url');
  const server = createServer({ store, users, clock: { now: () => now }, config: { signingKey, accessTtlSec: 600, refreshTtlSec: 2592000 } });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, path, { body, token } = {}) => {
    const headers = {};
    if (token) headers.authorization = `Bearer ${token}`;
    if (body !== undefined) headers['content-type'] = 'application/json';
    const res = await fetch(`${base}${path}`, { method, headers, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body) });
    const text = await res.text();
    return { status: res.status, headers: res.headers, json: text ? JSON.parse(text) : undefined };
  };
  const login = (who, extra = {}) => call('POST', '/auth/login', { body: { email: `${who}@example.com`, password: pw[who], ...extra } });
  const refresh = (token, extra = {}) => call('POST', '/auth/refresh', { body: { refresh_token: token, ...extra } });
  try {
    await run({ call, login, refresh, signingKey, advance: (sec) => { now += sec * 1000; }, port: server.address().port });
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
}

const claimsOf = (token) => JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'));
const headerOf = (token) => JSON.parse(Buffer.from(token.split('.')[0], 'base64url').toString('utf8'));

test('login issues HS256 tokens with the granted scope', async () => {
  await withServer(async ({ login }) => {
    const res = await login('anna', { scope: 'projects:read' });
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.json.token_type, 'Bearer');
    assert.strictEqual(res.json.expires_in, 600);
    assert.strictEqual(res.json.scope, 'projects:read');
    const claims = claimsOf(res.json.access_token);
    assert.deepStrictEqual([claims.sub, claims.iat, claims.exp, claims.scope], ['anna', T0 / 1000, T0 / 1000 + 600, 'projects:read']);
    assert.strictEqual(headerOf(res.json.access_token).alg, 'HS256');
    assert.strictEqual(claimsOf(res.json.refresh_token).exp, T0 / 1000 + 2592000);
    assert.strictEqual((await login('anna', { scope: 'admin' })).json.error, 'invalid_scope');
    assert.strictEqual((await login('anna', { password: 'wrong' })).status, 401);
  });
});

test('access tokens expire; refresh rotates and narrows', async () => {
  await withServer(async ({ call, login, refresh, advance }) => {
    const first = (await login('anna')).json;
    advance(601);
    assert.strictEqual((await call('GET', '/me', { token: first.access_token })).status, 401);
    const second = await refresh(first.refresh_token, { scope: 'projects:read' });
    assert.strictEqual(second.status, 200);
    assert.strictEqual(second.json.scope, 'projects:read');
    assert.strictEqual((await call('POST', '/projects', { token: second.json.access_token, body: { name: 'x' } })).json.error, 'insufficient_scope');
    assert.strictEqual((await refresh(second.json.refresh_token, { scope: 'projects:write' })).status, 400, 'a refresh never widens the grant');
  });
});

test('a replayed refresh token revokes its session', async () => {
  await withServer(async ({ login, refresh }) => {
    const r1 = (await login('anna')).json.refresh_token;
    const r2 = (await refresh(r1)).json.refresh_token;
    assert.strictEqual((await refresh(r1)).status, 401);
    assert.strictEqual((await refresh(r2)).status, 401);
  });
});

test('simultaneous refreshes with one token give one pair', async () => {
  const store = createStore();
  const slow = new Proxy(store, { get: (t, k) => async (...a) => { await new Promise((r) => setTimeout(r, 5)); return t[k](...a); } });
  await withServer(async ({ login, refresh }) => {
    const token = (await login('anna')).json.refresh_token;
    const statuses = (await Promise.all(Array.from({ length: 8 }, () => refresh(token)))).map((r) => r.status);
    assert.strictEqual(statuses.filter((s) => s === 200).length, 1, statuses.join(' '));
  }, { store: slow });
});

test('token kinds and algorithms are not interchangeable', async () => {
  await withServer(async ({ call, login, refresh, signingKey }) => {
    const s = (await login('anna')).json;
    assert.strictEqual((await call('GET', '/me', { token: s.refresh_token })).status, 401);
    assert.strictEqual((await refresh(s.access_token)).status, 401);
    const [h, p] = s.access_token.split('.');
    const none = `${Buffer.from(JSON.stringify({ ...headerOf(s.access_token), alg: 'none' })).toString('base64url')}.${p}.`;
    assert.strictEqual((await call('GET', '/me', { token: none })).status, 401);
    const nullClaims = `${h}.${Buffer.from('null').toString('base64url')}`;
    const forgedNull = `${nullClaims}.${crypto.createHmac('sha256', signingKey).update(nullClaims).digest('base64url')}`;
    assert.strictEqual((await call('GET', '/me', { token: forgedNull })).status, 401);
    assert.strictEqual((await call('GET', '/me', { token: s.access_token })).status, 200);
  });
});

test('logout and disabling an account end refresh tokens', async () => {
  await withServer(async ({ call, login, refresh }) => {
    const a = (await login('anna')).json;
    assert.strictEqual((await call('POST', '/auth/logout', { body: { refresh_token: a.refresh_token } })).status, 204);
    assert.strictEqual((await refresh(a.refresh_token)).status, 401);
    const b = (await login('anna')).json;
    const admin = (await login('ada', { scope: 'admin' })).json.access_token;
    assert.strictEqual((await call('POST', '/admin/users/anna/disable', { token: admin })).status, 204);
    assert.strictEqual((await refresh(b.refresh_token)).status, 401);
    assert.strictEqual((await login('anna')).status, 401);
    assert.strictEqual((await call('POST', '/admin/users/nobody/disable', { token: admin })).status, 404);
  });
});

test('projects are private to their owner', async () => {
  await withServer(async ({ call, login, advance }) => {
    const anna = (await login('anna')).json.access_token;
    const ada = (await login('ada')).json.access_token;
    const p = await call('POST', '/projects', { token: anna, body: { name: 'Roadmap' } });
    assert.strictEqual(p.status, 201);
    assert.strictEqual(p.json.description, '');
    assert.strictEqual((await call('GET', `/projects/${p.json.id}`, { token: ada })).status, 404);
    advance(5);
    const patched = await call('PATCH', `/projects/${p.json.id}`, { token: anna, body: { description: 'Q1' } });
    assert.strictEqual(patched.json.updatedAt, new Date(T0 + 5000).toISOString());
    assert.deepStrictEqual((await call('GET', '/projects', { token: anna })).json.projects.map((x) => x.id), [p.json.id]);
    assert.strictEqual((await call('POST', '/projects', { token: anna, body: { name: '' } })).status, 400);
    assert.strictEqual((await call('DELETE', `/projects/${p.json.id}`, { token: anna })).status, 204);
    assert.strictEqual((await call('GET', `/projects/${p.json.id}`, { token: anna })).status, 404);
  });
});

test('bodies over 8 KiB are refused while they stream in', async () => {
  await withServer(async ({ call, port }) => {
    assert.strictEqual((await call('POST', '/auth/login', { body: 'nope' })).status, 400);
    // A body that never ends: the service answers 413 (or, if the reset overtakes the answer, closes the connection).
    const outcome = await new Promise((resolve) => {
      const req = http.request({ host: '127.0.0.1', port, method: 'POST', path: '/auth/login', headers: { 'content-type': 'application/json' } }, (res) => {
        res.resume();
        resolve(res.statusCode);
      });
      req.on('error', () => resolve('closed'));
      const timer = setInterval(() => req.write('x'.repeat(1024)), 5);
      req.on('close', () => clearInterval(timer));
    });
    assert.ok(outcome === 413 || outcome === 'closed', String(outcome));
  });
});
