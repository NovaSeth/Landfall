'use strict';
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const { createStore } = require('../src/store.js');
const { createUsers } = require('../src/users.js');

test('the store keeps ids unique per collection and returns copies', async () => {
  const store = createStore();
  assert.strictEqual(await store.insert('notes', { id: 'n1', text: 'hello', done: false }), true);
  assert.strictEqual(await store.insert('notes', { id: 'n1', text: 'again' }), false);
  assert.strictEqual(await store.insert('other', { id: 'n1' }), true);
  const note = await store.get('notes', 'n1');
  note.text = 'changed';
  assert.strictEqual((await store.get('notes', 'n1')).text, 'hello');
  assert.deepStrictEqual(await store.find('notes', { done: false }), [{ id: 'n1', text: 'hello', done: false }]);
  assert.deepStrictEqual(await store.find('notes', { done: true }), []);
  assert.strictEqual(await store.update('notes', 'n1', { done: true }, { done: true }), null);
  assert.deepStrictEqual(await store.update('notes', 'n1', { done: true }, { done: false }), { id: 'n1', text: 'hello', done: true });
  assert.strictEqual(await store.update('notes', 'missing', { done: true }), null);
  assert.strictEqual(await store.remove('notes', 'n1'), true);
  assert.strictEqual(await store.get('notes', 'n1'), null);
});

test('the directory verifies passwords and disables accounts', async () => {
  const password = crypto.randomBytes(12).toString('hex');
  const users = createUsers([{ id: 'u1', email: 'Anna@Example.com', password, scopes: ['projects:read'] }]);
  assert.deepStrictEqual(await users.verify('anna@example.com', password), { id: 'u1', email: 'anna@example.com', scopes: ['projects:read'], disabled: false });
  assert.strictEqual(await users.verify('anna@example.com', `${password}x`), null);
  assert.strictEqual(await users.verify('nobody@example.com', password), null);
  assert.strictEqual(await users.disable('u1'), true);
  assert.strictEqual((await users.get('u1')).disabled, true);
  assert.strictEqual((await users.verify('anna@example.com', password)).disabled, true);
  assert.strictEqual(await users.disable('u2'), false);
  assert.strictEqual(await users.get('u2'), null);
});
