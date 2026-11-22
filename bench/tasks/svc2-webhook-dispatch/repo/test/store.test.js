'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createStore } = require('../src/store.js');
const { createApiKeys } = require('../src/api-keys.js');

test('the store returns copies, filters and compares-and-sets', async () => {
  const store = createStore();
  await store.put({ id: 'a', kind: 'note', n: 1 });
  await store.put({ id: 'b', kind: 'note', n: 2 });
  await store.put({ id: 'c', kind: 'other', n: 1 });
  const a = await store.get('a');
  a.n = 99;
  assert.strictEqual((await store.get('a')).n, 1);
  assert.deepStrictEqual((await store.list({ kind: 'note' })).map((r) => r.id), ['a', 'b']);
  assert.deepStrictEqual((await store.list({ n: 1 })).map((r) => r.id), ['a', 'c']);
  assert.strictEqual(await store.updateIf('a', { n: 2 }, { n: 3 }), null);
  assert.deepStrictEqual(await store.updateIf('a', { n: 1 }, { n: 3 }), { id: 'a', kind: 'note', n: 3 });
  assert.strictEqual(await store.updateIf('zzz', {}, { n: 3 }), null);
  assert.strictEqual(await store.remove('a'), true);
  assert.strictEqual(await store.remove('a'), false);
  assert.strictEqual(await store.get('a'), null);
});

test('API keys map to their user and tenant', () => {
  const keys = createApiKeys();
  const anna = keys.issue('anna', 'acme');
  assert.deepStrictEqual(keys.userFor(anna), { userId: 'anna', tenantId: 'acme' });
  assert.strictEqual(keys.userFor(`${anna}x`), null);
  assert.strictEqual(keys.userFor(undefined), null);
  assert.strictEqual(keys.revoke(anna), true);
  assert.strictEqual(keys.userFor(anna), null);
});
