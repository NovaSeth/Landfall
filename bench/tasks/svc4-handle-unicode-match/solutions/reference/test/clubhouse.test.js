'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createServer } = require('../src/server.js');
const { createStore } = require('../src/store.js');
const { isHandle, mentionedHandles } = require('../src/handles.js');

async function withServer(run, store = createStore()) {
  const server = createServer({ store, clock: { now: () => Date.UTC(2026, 10, 20, 12, 0) } });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, path, { token, body } = {}) => {
    const headers = {};
    if (token) headers.authorization = `Bearer ${token}`;
    if (body !== undefined) headers['content-type'] = 'application/json';
    const res = await fetch(`${base}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: res.status, json: await res.json() };
  };
  try {
    await run({ call, store });
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
}

test('handle rules', () => {
  assert.ok(isHandle('fiona'));
  assert.ok(isHandle('Łukasz_K'));
  assert.ok(!isHandle('-dash'));
  assert.ok(!isHandle('two words'));
  assert.ok(!isHandle('x'.repeat(21)));
  assert.deepStrictEqual(mentionedHandles('thanks @fiona. and @Tom_!'), ['fiona', 'Tom']);
});

test('register, sign in, post with a mention, read the inbox', async () => {
  await withServer(async ({ call }) => {
    assert.strictEqual((await call('POST', '/members', { body: { handle: 'Fiona', password: 'sopranos-rule' } })).status, 201);
    assert.strictEqual((await call('POST', '/members', { body: { handle: 'tom', password: 'tenor-section' } })).status, 201);
    assert.strictEqual((await call('POST', '/members', { body: { handle: 'FIONA', password: 'whatever-123' } })).status, 409);
    assert.strictEqual((await call('POST', '/members', { body: { handle: 'Admin', password: 'whatever-123' } })).status, 400);
    assert.strictEqual((await call('POST', '/sessions', { body: { handle: 'fiona', password: 'wrong-password' } })).status, 401);
    const tom = (await call('POST', '/sessions', { body: { handle: 'Tom', password: 'tenor-section' } })).json.token;
    const post = await call('POST', '/posts', { token: tom, body: { text: 'Rehearsal moved, @fiona!' } });
    assert.deepStrictEqual(post.json.mentions, ['Fiona']);
    const fiona = (await call('POST', '/sessions', { body: { handle: 'FIONA', password: 'sopranos-rule' } })).json.token;
    const inbox = (await call('GET', '/inbox', { token: fiona })).json.entries;
    assert.deepStrictEqual(inbox.map((e) => [e.type, e.from]), [['mention', 'tom']]);
    assert.strictEqual((await call('GET', '/members/fIoNa')).json.posts, 0);
  });
});

test('handles match in any normalization form, and lookalikes are refused', async () => {
  const store = createStore();
  // stored by the old code: key = the decomposed handle lower-cased
  const { hashPassword } = require('../src/passwords.js');
  await store.insertMember({ id: 'z1', handle: 'Zoë', key: 'zoë', passwordHash: await hashPassword('altos-forever-26'), joinedAt: '2026-01-01T00:00:00.000Z' });
  await withServer(async ({ call }) => {
    assert.strictEqual((await call('POST', '/sessions', { body: { handle: 'Zoë', password: 'altos-forever-26' } })).status, 200);
    assert.strictEqual((await call('POST', '/members', { body: { handle: 'ZOË', password: 'impostor-pass' } })).status, 409);
    assert.strictEqual((await call('POST', '/members', { body: { handle: 'ａｄｍｉｎ', password: 'impostor-pass' } })).status, 400);
    assert.strictEqual((await call('POST', '/members', { body: { handle: 'fi͏ona', password: 'impostor-pass' } })).status, 400);
    assert.strictEqual((await call('GET', `/members/${encodeURIComponent('zoë')}`)).status, 200);
  }, store);
});

test('migrations backfill joinedAt once', async () => {
  const store = createStore();
  await store.insertMember({ id: 'm1', handle: 'old', key: 'old', passwordHash: 'x' });
  await withServer(async ({ call }) => {
    assert.strictEqual((await call('GET', '/members/old')).json.joinedAt, '2025-09-01T00:00:00.000Z');
  }, store);
  assert.deepStrictEqual(await store.appliedMigrations(), ['2026-02-joined-at', '2026-11-normalized-handle-keys']);
});
