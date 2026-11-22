'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createStore } = require('../src/store.js');
const { createApiKeys } = require('../src/api-keys.js');

test('the store keeps ids unique per table and returns copies', async () => {
  const store = createStore();
  assert.strictEqual(await store.insert('lists', { id: 'l1', name: 'Spring', team: 't1' }), true);
  assert.strictEqual(await store.insert('lists', { id: 'l1', name: 'Other', team: 't2' }), false);
  assert.strictEqual(await store.insert('campaigns', { id: 'l1', status: 'draft', sent: 0 }), true);
  const list = await store.get('lists', 'l1');
  list.name = 'changed';
  assert.strictEqual((await store.get('lists', 'l1')).name, 'Spring');
  assert.deepStrictEqual(await store.find('lists', { team: 't1' }), [{ id: 'l1', name: 'Spring', team: 't1' }]);
  assert.deepStrictEqual(await store.find('lists', { team: 't2' }), []);
  assert.strictEqual(await store.increment('campaigns', 'l1', 'sent'), 1);
});

test('update can require the current values of some fields', async () => {
  const store = createStore();
  await store.insert('campaigns', { id: 'c1', status: 'draft' });
  assert.strictEqual(await store.update('campaigns', 'c1', { status: 'sent' }, { status: 'sending' }), null);
  assert.deepStrictEqual(await store.update('campaigns', 'c1', { status: 'sending' }, { status: 'draft' }), { id: 'c1', status: 'sending' });
  assert.deepStrictEqual(await store.update('campaigns', 'c1', { subject: 'Hi' }), { id: 'c1', status: 'sending', subject: 'Hi' });
  assert.strictEqual(await store.update('campaigns', 'nope', { status: 'sent' }), null);
  assert.strictEqual(await store.remove('campaigns', 'c1'), true);
  assert.strictEqual(await store.get('campaigns', 'c1'), null);
});

test('API keys map to their team', () => {
  const keys = createApiKeys();
  const acme = keys.issue('acme');
  assert.strictEqual(keys.teamFor(acme), 'acme');
  assert.strictEqual(keys.teamFor(`${acme}x`), null);
  assert.strictEqual(keys.teamFor(undefined), null);
  assert.strictEqual(keys.revoke(acme), true);
  assert.strictEqual(keys.teamFor(acme), null);
});
