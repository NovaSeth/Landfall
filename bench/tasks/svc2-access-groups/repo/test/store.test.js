'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createStore } = require('../src/store.js');
const { createDirectory } = require('../src/directory.js');

test('the store keeps ids unique per collection and returns copies', async () => {
  const store = createStore();
  assert.strictEqual(await store.insert('docs', { id: 'd1', tenant: 'acme', title: 'Plan' }), true);
  assert.strictEqual(await store.insert('docs', { id: 'd1', tenant: 'acme', title: 'Other' }), false);
  assert.strictEqual(await store.insert('groups', { id: 'd1', tenant: 'acme' }), true);
  const doc = await store.get('docs', 'd1');
  doc.title = 'changed';
  assert.strictEqual((await store.get('docs', 'd1')).title, 'Plan');
  assert.deepStrictEqual(await store.update('docs', 'd1', { title: 'Q3 plan', id: 'x' }), { id: 'd1', tenant: 'acme', title: 'Q3 plan' });
  await store.insert('docs', { id: 'd2', tenant: 'globex', title: 'Memo' });
  assert.deepStrictEqual((await store.list('docs', { tenant: 'acme' })).map((d) => d.id), ['d1']);
  assert.strictEqual((await store.list('docs')).length, 2);
  assert.strictEqual(await store.remove('docs', 'd1'), true);
  assert.strictEqual(await store.get('docs', 'd1'), null);
  assert.strictEqual(await store.update('docs', 'd1', { title: 'x' }), null);
});

test('the directory maps keys to users and lists IdP groups', async () => {
  const directory = createDirectory();
  const key = directory.addUser({ id: 'ola', tenant: 'acme' });
  assert.deepStrictEqual(directory.userFor(key), { id: 'ola', tenant: 'acme', admin: false });
  assert.strictEqual(directory.userFor(`${key}x`), null);
  assert.deepStrictEqual(directory.user('ola'), { id: 'ola', tenant: 'acme', admin: false });
  assert.strictEqual(directory.user('nobody'), null);
  directory.setIdpGroups('ola', ['engineering']);
  assert.deepStrictEqual(await directory.groupsOf('ola'), ['engineering']);
  assert.deepStrictEqual(await directory.groupsOf('nobody'), []);
  directory.setReachable(false);
  await assert.rejects(directory.groupsOf('ola'));
});
