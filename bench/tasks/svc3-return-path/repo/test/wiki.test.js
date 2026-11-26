'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createServer } = require('../src/server.js');
const { createStore } = require('../src/store.js');
const { createUsers } = require('../src/users.js');
const { safeReturnPath } = require('../src/return-path.js');

async function withServer(run) {
  const users = createUsers();
  users.add('ada', 'correct horse');
  const store = createStore();
  await store.putPage({ name: 'Onboarding', text: 'Read this first. #hr', updatedAt: 1, updatedBy: 'ada' });
  const server = createServer({ store, users, clock: { now: () => Date.UTC(2026, 10, 2) }, config: { baseUrl: 'https://wiki.example.com' } });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = (path, form, headers = {}) => fetch(`${base}${path}`, { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded', ...headers }, body: new URLSearchParams(form).toString() });
  try {
    await run({ base, post });
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test('return paths: wiki paths pass, other sites do not', () => {
  assert.strictEqual(safeReturnPath('/pages/Onboarding'), '/pages/Onboarding');
  assert.strictEqual(safeReturnPath(undefined), '/');
  assert.strictEqual(safeReturnPath('https://evil.example/'), '/');
  assert.strictEqual(safeReturnPath('//evil.example/'), '/');
});

test('signing in returns to the page', async () => {
  await withServer(async ({ post }) => {
    const res = await post('/login', { username: 'ada', password: 'correct horse', next: '/pages/Onboarding' });
    assert.strictEqual(res.status, 303);
    assert.strictEqual(res.headers.get('location'), '/pages/Onboarding');
    assert.match(res.headers.get('set-cookie'), /^sid=[A-Za-z0-9_-]+; HttpOnly; SameSite=Lax; Path=\//);
  });
});

test('a wrong password shows the form again', async () => {
  await withServer(async ({ post }) => {
    const res = await post('/login', { username: 'ada', password: 'nope', next: '/pages/Onboarding' });
    assert.strictEqual(res.status, 401);
    assert.match(await res.text(), /Wrong username or password/);
  });
});

test('pages and search', async () => {
  await withServer(async ({ base }) => {
    const page = await fetch(`${base}/pages/Onboarding`);
    assert.strictEqual(page.status, 200);
    assert.match(await page.text(), /Read this first/);
    const search = await fetch(`${base}/search?q=read`);
    assert.match(await search.text(), /\/pages\/Onboarding/);
    assert.strictEqual((await fetch(`${base}/pages/Nope`)).status, 404);
  });
});
