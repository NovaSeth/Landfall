'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createStore } = require('../src/store.js');

test('get resolves to undefined for a missing key and to the stored value otherwise', async () => {
  const store = createStore();
  assert.strictEqual(await store.get('missing'), undefined);
  await store.set('tenant:acme', { name: 'Acme sp. z o.o.', city: 'Kraków' });
  assert.deepStrictEqual(await store.get('tenant:acme'), { name: 'Acme sp. z o.o.', city: 'Kraków' });
});

test('values are copied in and out', async () => {
  const store = createStore();
  const value = { tags: ['vip'] };
  await store.set('k', value);
  value.tags.push('changed');
  const read = await store.get('k');
  read.tags.push('changed again');
  assert.deepStrictEqual(await store.get('k'), { tags: ['vip'] });
});

test('update applies fn to the current value and resolves to the new one', async () => {
  const store = createStore();
  assert.strictEqual(await store.update('n', (n = 0) => n + 5), 5);
  assert.strictEqual(await store.update('n', (n = 0) => n + 1), 6);
  assert.strictEqual(await store.get('n'), 6);
});

test('a throwing fn writes nothing', async () => {
  const store = createStore();
  await store.set('n', 1);
  await assert.rejects(store.update('n', () => { throw new Error('nope'); }), /nope/);
  assert.strictEqual(await store.get('n'), 1);
});

test('concurrent updates of one key are applied one after another', async () => {
  const store = createStore();
  await Promise.all(Array.from({ length: 20 }, () => store.update('n', (n = 0) => n + 1)));
  assert.strictEqual(await store.get('n'), 20);
});
