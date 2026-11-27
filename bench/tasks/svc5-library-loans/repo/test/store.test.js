'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createStore } = require('../src/store.js');

test('the store returns copies and supports compare-and-set', async () => {
  const store = createStore();
  assert.strictEqual(await store.insert('copies', { id: 'B1', title: 'Solaris', replacementCents: 4500 }), true);
  assert.strictEqual(await store.insert('copies', { id: 'B1', title: 'Other' }), false);
  const doc = await store.get('copies', 'B1');
  doc.title = 'changed';
  assert.strictEqual((await store.get('copies', 'B1')).title, 'Solaris');
  assert.deepStrictEqual((await store.find('copies', { title: 'Solaris' })).map((d) => d.id), ['B1']);
  assert.strictEqual(await store.update('copies', 'B1', { title: 'X' }, { expect: { title: 'Nope' } }), false);
  assert.strictEqual((await store.update('copies', 'B1', { title: 'X' }, { expect: { title: 'Solaris' } })).title, 'X');
  assert.deepStrictEqual(await Promise.all([store.nextId('loans'), store.nextId('loans')]), [1, 2]);
});
