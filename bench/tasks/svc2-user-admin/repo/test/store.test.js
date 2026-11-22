'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createStore } = require('../src/store.js');
const { createHasher } = require('../src/hasher.js');

const user = (id, email) => ({ id, email, name: id, locale: 'en', role: 'member', status: 'active', passwordHash: 'x',
  mustChangePassword: false, createdAt: '2026-01-01T00:00:00.000Z', lastLoginAt: null });

test('users are unique by id and email, and reads are copies', async () => {
  const { users } = createStore();
  assert.strictEqual(await users.insert(user('u1', 'ann@example.com')), true);
  assert.strictEqual(await users.insert(user('u1', 'other@example.com')), false);
  assert.strictEqual(await users.insert(user('u2', 'ann@example.com')), false);
  const ann = await users.get('u1');
  ann.name = 'changed';
  assert.strictEqual((await users.get('u1')).name, 'u1');
  assert.strictEqual((await users.findByEmail('ann@example.com')).id, 'u1');
  assert.strictEqual(await users.findByEmail('nobody@example.com'), null);
});

test('update merges fields, put replaces the record', async () => {
  const { users } = createStore();
  await users.insert(user('u1', 'ann@example.com'));
  assert.strictEqual((await users.update('u1', { name: 'Ann' })).name, 'Ann');
  assert.strictEqual((await users.get('u1')).role, 'member');
  assert.strictEqual(await users.update('nope', { name: 'x' }), null);
  assert.strictEqual(await users.put({ ...user('u1', 'ann@example.com'), role: 'admin' }), true);
  assert.deepStrictEqual([(await users.get('u1')).name, (await users.get('u1')).role], ['u1', 'admin']);
  assert.deepStrictEqual((await users.list()).map((u) => u.id), ['u1']);
});

test('sessions', async () => {
  const { sessions } = createStore();
  assert.strictEqual(await sessions.insert({ id: 's1', userId: 'u1' }), true);
  assert.strictEqual(await sessions.insert({ id: 's1', userId: 'u2' }), false);
  await sessions.insert({ id: 's2', userId: 'u1' });
  await sessions.insert({ id: 's3', userId: 'u2' });
  assert.strictEqual((await sessions.get('s1')).userId, 'u1');
  assert.strictEqual(await sessions.removeForUser('u1'), 2);
  assert.strictEqual(await sessions.get('s2'), null);
  assert.strictEqual(await sessions.remove('s3'), true);
  assert.strictEqual(await sessions.remove('s3'), false);
});

test('the production hasher verifies only the right password', async () => {
  const hasher = createHasher();
  const hash = await hasher.hash('correct horse battery');
  assert.strictEqual(await hasher.verify('correct horse battery', hash), true);
  assert.strictEqual(await hasher.verify('wrong', hash), false);
  assert.strictEqual(await hasher.verify('x', 'garbage'), false);
});
