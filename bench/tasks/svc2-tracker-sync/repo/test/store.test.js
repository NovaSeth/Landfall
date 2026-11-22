'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createStore } = require('../src/store.js');
const { createApiKeys } = require('../src/api-keys.js');

test('the store upserts by id and returns copies', async () => {
  const store = createStore();
  await store.put({ id: 7, title: 'Login fails' });
  await store.put({ id: 8, title: 'Typo' });
  const issue = await store.get(7);
  issue.title = 'changed';
  assert.strictEqual((await store.get(7)).title, 'Login fails');
  await store.put({ id: 7, title: 'Login fails on Safari' });
  assert.deepStrictEqual((await store.list()).map((i) => i.title).sort(), ['Login fails on Safari', 'Typo']);
  assert.strictEqual(await store.get(9), null);
  assert.strictEqual(await store.getMeta('cursor'), null);
  await store.setMeta('cursor', '2026-10-30T14:05:00Z');
  assert.strictEqual(await store.getMeta('cursor'), '2026-10-30T14:05:00Z');
});

test('API keys tell the user and whether it is an admin', () => {
  const keys = createApiKeys();
  const anna = keys.issue('anna', { admin: true });
  const jan = keys.issue('jan');
  assert.deepStrictEqual(keys.lookup(anna), { user: 'anna', admin: true });
  assert.deepStrictEqual(keys.lookup(jan), { user: 'jan', admin: false });
  assert.strictEqual(keys.lookup(`${jan}x`), null);
  assert.strictEqual(keys.lookup(undefined), null);
  assert.strictEqual(keys.revoke(jan), true);
  assert.strictEqual(keys.lookup(jan), null);
});
