'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createStore } = require('../src/store.js');
const { createAccounts } = require('../src/accounts.js');

test('the store keeps ids unique, filters and returns copies', async () => {
  const store = createStore();
  assert.strictEqual(await store.insert('orgs', { id: 'o1', name: 'Acme', plan: 'free' }), true);
  assert.strictEqual(await store.insert('orgs', { id: 'o1', name: 'Other' }), false);
  assert.strictEqual(await store.insert('orgs', { id: 'o2', name: 'Beta', plan: 'team' }), true);
  const org = await store.get('orgs', 'o1');
  org.name = 'changed';
  assert.strictEqual((await store.get('orgs', 'o1')).name, 'Acme');
  assert.deepStrictEqual((await store.find('orgs', { plan: 'team' })).map((o) => o.id), ['o2']);
  assert.deepStrictEqual(await store.update('orgs', 'o1', { name: 'Acme Labs', id: 'zz' }), { id: 'o1', name: 'Acme Labs', plan: 'free' });
  assert.strictEqual(await store.remove('orgs', 'o1'), true);
  assert.strictEqual(await store.get('orgs', 'o1'), null);
  assert.strictEqual(await store.update('orgs', 'o1', { name: 'x' }), null);
});

test('transactions run one at a time', async () => {
  const store = createStore();
  const order = [];
  await Promise.all([1, 2].map((n) => store.transaction(async (tx) => {
    order.push(`start ${n}`);
    await tx.insert('things', { id: String(n) });
    order.push(`end ${n}`);
  })));
  assert.deepStrictEqual(order, ['start 1', 'end 1', 'start 2', 'end 2']);
  await assert.rejects(store.transaction(async () => { throw new Error('boom'); }), /boom/);
  assert.strictEqual(await store.transaction(async (tx) => (await tx.find('things')).length), 2);
});

test('accounts map API keys to their user', () => {
  const accounts = createAccounts();
  const ana = accounts.register('ana@example.com');
  assert.deepStrictEqual(accounts.userFor(ana.key), { id: ana.id, email: 'ana@example.com' });
  assert.strictEqual(accounts.userFor(`${ana.key}x`), null);
  assert.strictEqual(accounts.userFor(undefined), null);
});
