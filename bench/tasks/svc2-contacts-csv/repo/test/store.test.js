'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createStore } = require('../src/store.js');
const { createApiKeys } = require('../src/api-keys.js');

test('the store keeps contacts by id, per team, and returns copies', async () => {
  const store = createStore();
  const anna = { id: 'c1', teamId: 'red', email: 'anna@example.com', name: 'Anna', company: '', phone: '', tags: ['vip'], createdAt: '2026-11-20T08:00:00.000Z' };
  await store.insertContact(anna);
  await store.insertContact({ ...anna, id: 'c2', teamId: 'blue' });
  const read = await store.getContact('c1');
  read.tags.push('changed');
  assert.deepStrictEqual((await store.getContact('c1')).tags, ['vip']);
  assert.deepStrictEqual((await store.updateContact('c1', { name: 'Anna N', id: 'other' })).name, 'Anna N');
  assert.strictEqual((await store.getContact('c1')).id, 'c1');
  assert.strictEqual(await store.updateContact('missing', { name: 'x' }), null);
  assert.deepStrictEqual((await store.listContacts('red')).map((c) => c.id), ['c1']);
  assert.deepStrictEqual(await store.listContacts('green'), []);
  await store.insertImport({ id: 'i1', created: 1 });
  assert.deepStrictEqual(await store.getImport('i1'), { id: 'i1', created: 1 });
  assert.strictEqual(await store.getImport('i2'), null);
});

test('API keys map to their user and team', () => {
  const keys = createApiKeys();
  const anna = keys.issue('anna', 'red');
  assert.deepStrictEqual(keys.whoFor(anna), { userId: 'anna', teamId: 'red' });
  assert.strictEqual(keys.whoFor(`${anna}x`), null);
  assert.strictEqual(keys.whoFor(undefined), null);
  assert.strictEqual(keys.revoke(anna), true);
  assert.strictEqual(keys.whoFor(anna), null);
});
