'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createStore } = require('../src/store.js');
const { createApiKeys } = require('../src/api-keys.js');

test('the store keeps ids unique and returns copies', async () => {
  const store = createStore();
  const ticket = { id: 't1', tenantId: 'acme', subject: 'Printer offline', tags: ['hardware'] };
  assert.strictEqual(await store.insert(ticket), true);
  assert.strictEqual(await store.insert({ ...ticket, subject: 'Other' }), false);
  const read = await store.get('t1');
  read.tags.push('changed');
  assert.deepStrictEqual((await store.get('t1')).tags, ['hardware']);
  assert.strictEqual((await store.update('t1', { status: 'open' })).status, 'open');
  assert.strictEqual((await store.list()).length, 1);
  assert.strictEqual(await store.remove('t1'), true);
  assert.strictEqual(await store.get('t1'), null);
  assert.strictEqual(await store.update('t1', { status: 'open' }), null);
});

test('API keys tell who they belong to', () => {
  const keys = createApiKeys();
  const ada = keys.issue({ userId: 'u-ada', tenantId: 'acme', role: 'agent' });
  assert.deepStrictEqual(keys.whoFor(ada), { userId: 'u-ada', tenantId: 'acme', role: 'agent' });
  assert.strictEqual(keys.whoFor(`${ada}x`), null);
  assert.strictEqual(keys.whoFor(undefined), null);
  assert.strictEqual(keys.revoke(ada), true);
  assert.strictEqual(keys.whoFor(ada), null);
});
