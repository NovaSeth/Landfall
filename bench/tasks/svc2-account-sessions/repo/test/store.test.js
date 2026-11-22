'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createStore } = require('../src/store.js');

test('the store keeps ids unique per table and returns copies', async () => {
  const store = createStore();
  assert.strictEqual(await store.insert('notes', { id: 'n1', text: 'first', pinned: false }), true);
  assert.strictEqual(await store.insert('notes', { id: 'n1', text: 'again' }), false);
  assert.strictEqual(await store.insert('drafts', { id: 'n1', text: 'other table' }), true);
  const note = await store.get('notes', 'n1');
  note.text = 'changed';
  assert.strictEqual((await store.get('notes', 'n1')).text, 'first');
  assert.deepStrictEqual(await store.update('notes', 'n1', { pinned: true }), { id: 'n1', text: 'first', pinned: true });
  assert.strictEqual(await store.update('notes', 'n2', { pinned: true }), null);
  await store.insert('notes', { id: 'n2', text: 'second', pinned: true });
  assert.deepStrictEqual((await store.find('notes', { pinned: true })).map((n) => n.id), ['n1', 'n2']);
  assert.deepStrictEqual((await store.find('notes', {})).length, 2);
  assert.strictEqual(await store.remove('notes', 'n1'), true);
  assert.strictEqual(await store.remove('notes', 'n1'), false);
  assert.strictEqual(await store.get('notes', 'n1'), null);
  assert.deepStrictEqual(await store.find('nothing-here', {}), []);
});
