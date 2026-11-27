'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createStore } = require('../src/store.js');

test('the store returns copies and supports compare-and-set', async () => {
  const store = createStore();
  assert.strictEqual(await store.insert('things', { id: 'shop/a', version: 1 }), true);
  assert.strictEqual(await store.insert('things', { id: 'shop/a', version: 9 }), false);
  const doc = await store.get('things', 'shop/a');
  doc.version = 5;
  assert.strictEqual((await store.get('things', 'shop/a')).version, 1);
  assert.strictEqual(await store.update('things', 'shop/a', { version: 2 }, { expect: { version: 7 } }), false);
  assert.strictEqual((await store.update('things', 'shop/a', { version: 2 }, { expect: { version: 1 } })).version, 2);
  assert.deepStrictEqual((await store.find('things', { version: 2 })).map((d) => d.id), ['shop/a']);
  assert.deepStrictEqual(await Promise.all([store.nextId('seq'), store.nextId('seq')]), [1, 2]);
});
