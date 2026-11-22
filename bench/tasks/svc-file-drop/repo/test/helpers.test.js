'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createMemoryStore } = require('../src/store.js');
const { createUsers } = require('../src/users.js');

test('the store copies records in and out and finds by field equality', async () => {
  const store = createMemoryStore();
  const record = { id: 'f1', ownerId: 'anna', name: 'a.txt', size: 3 };
  await store.insert('files', record);
  record.name = 'changed';
  assert.strictEqual((await store.get('files', 'f1')).name, 'a.txt');
  await store.insert('files', { id: 'f2', ownerId: 'jan', name: 'b.txt', size: 4 });
  assert.deepStrictEqual((await store.find('files', { ownerId: 'jan' })).map((r) => r.id), ['f2']);
  assert.deepStrictEqual((await store.find('files')).map((r) => r.id), ['f1', 'f2']);
  await assert.rejects(store.insert('files', { id: 'f1' }));
  assert.strictEqual((await store.update('files', 'f1', { size: 9 })).size, 9);
  assert.strictEqual(await store.update('files', 'nope', { size: 1 }), null);
  assert.strictEqual(await store.remove('files', 'f1'), true);
  assert.strictEqual(await store.get('files', 'f1'), null);
});

test('users are found by API key', () => {
  const users = createUsers([{ id: 'anna', name: 'Anna Kowalska', apiKey: 'anna-key-0123456789abcdef' }]);
  assert.deepStrictEqual(users.authenticate('anna-key-0123456789abcdef'), { id: 'anna', name: 'Anna Kowalska' });
  assert.strictEqual(users.authenticate('anna-key-0123456789abcdeX'), null);
  assert.strictEqual(users.authenticate(undefined), null);
});
