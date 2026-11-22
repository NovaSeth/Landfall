'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createStore } = require('../src/store.js');
const { createApiKeys } = require('../src/api-keys.js');

test('the store keeps aliases unique and returns copies', async () => {
  const store = createStore();
  assert.strictEqual(await store.insert({ alias: 'spring-sale', url: 'https://example.com/', hits: 0 }), true);
  assert.strictEqual(await store.insert({ alias: 'spring-sale', url: 'https://other.example/', hits: 0 }), false);
  const link = await store.get('spring-sale');
  link.url = 'changed';
  assert.strictEqual((await store.get('spring-sale')).url, 'https://example.com/');
  assert.strictEqual(await store.increment('spring-sale', 'hits'), 1);
  assert.deepStrictEqual(await store.update('spring-sale', { title: 'Spring' }), { alias: 'spring-sale', url: 'https://example.com/', hits: 1, title: 'Spring' });
  assert.strictEqual(await store.remove('spring-sale'), true);
  assert.strictEqual(await store.get('spring-sale'), null);
  assert.strictEqual(await store.increment('spring-sale', 'hits'), null);
});

test('API keys map to their user', () => {
  const keys = createApiKeys();
  const anna = keys.issue('anna');
  assert.strictEqual(keys.userFor(anna), 'anna');
  assert.strictEqual(keys.userFor(`${anna}x`), null);
  assert.strictEqual(keys.userFor(undefined), null);
  assert.strictEqual(keys.revoke(anna), true);
  assert.strictEqual(keys.userFor(anna), null);
});
