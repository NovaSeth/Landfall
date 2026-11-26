'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createServer } = require('../src/server.js');
const { createStore } = require('../src/store.js');

async function withServer(run, config = {}) {
  const mails = [];
  const entries = [];
  const deps = {
    store: createStore(),
    clock: { now: () => Date.UTC(2026, 10, 2, 9, 30) },
    mailer: { send: async (mail) => { mails.push(mail); } },
    audit: { record: (entry) => entries.push(entry) },
    config: { resetUrl: 'https://portal.example.com/reset', ...config },
  };
  const server = createServer(deps);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = (path, body, headers = {}) => fetch(`${base}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
  try {
    await run({ base, post, mails, entries });
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test('health', async () => {
  await withServer(async ({ base }) => {
    const res = await fetch(`${base}/health`);
    assert.strictEqual(res.status, 200);
    assert.deepStrictEqual(await res.json(), { ok: true });
  });
});

test('sign up, sign in, list sessions, sign out', async () => {
  await withServer(async ({ base, post, entries }) => {
    const created = await post('/signup', { email: ' Ada@Example.com ', password: 'correct horse' });
    assert.strictEqual(created.status, 201);
    assert.strictEqual((await created.json()).email, 'ada@example.com');
    const login = await post('/login', { email: 'ada@example.com', password: 'correct horse' });
    assert.strictEqual(login.status, 200);
    const { token } = await login.json();
    const list = await fetch(`${base}/sessions`, { headers: { authorization: `Bearer ${token}` } });
    const { sessions } = await list.json();
    assert.strictEqual(sessions.length, 1);
    assert.strictEqual(sessions[0].address, '127.0.0.1');
    assert.strictEqual(sessions[0].current, true);
    assert.strictEqual((await post('/logout', {}, { authorization: `Bearer ${token}` })).status, 204);
    assert.strictEqual((await fetch(`${base}/sessions`, { headers: { authorization: `Bearer ${token}` } })).status, 401);
    assert.deepStrictEqual(entries.map((e) => e.event), ['signup', 'login.success', 'logout']);
  });
});

test('five failed sign-ins from one address throttle that address', async () => {
  await withServer(async ({ post }) => {
    await post('/signup', { email: 'ada@example.com', password: 'correct horse' });
    for (let i = 0; i < 5; i += 1) assert.strictEqual((await post('/login', { email: 'ada@example.com', password: 'wrong' })).status, 401);
    assert.strictEqual((await post('/login', { email: 'ada@example.com', password: 'correct horse' })).status, 429);
  });
});

test('a reset link is mailed and works once', async () => {
  await withServer(async ({ post, mails }) => {
    await post('/signup', { email: 'ada@example.com', password: 'correct horse' });
    assert.strictEqual((await post('/password-reset', { email: 'ada@example.com' })).status, 202);
    assert.strictEqual((await post('/password-reset', { email: 'nobody@example.com' })).status, 202);
    assert.strictEqual(mails.length, 1);
    const token = /token=([A-Za-z0-9_-]+)/.exec(mails[0].text)[1];
    assert.strictEqual((await post('/password-reset/confirm', { token, password: 'battery staple' })).status, 204);
    assert.strictEqual((await post('/password-reset/confirm', { token, password: 'battery staple' })).status, 400);
    assert.strictEqual((await post('/login', { email: 'ada@example.com', password: 'battery staple' })).status, 200);
  });
});
