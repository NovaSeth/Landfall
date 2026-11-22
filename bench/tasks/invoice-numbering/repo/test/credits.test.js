'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createStore } = require('../src/store.js');
const { creditBalance, addCredit, spendCredit, InsufficientCreditError } = require('../src/credits.js');

test('a new tenant has no credit', async () => {
  assert.strictEqual(await creditBalance(createStore(), 'acme'), 0);
});

test('credit is added and spent per tenant', async () => {
  const store = createStore();
  assert.strictEqual(await addCredit(store, 'acme', 5000), 5000);
  assert.strictEqual(await spendCredit(store, 'acme', 1200), 3800);
  await addCredit(store, 'zolw', 700);
  assert.strictEqual(await creditBalance(store, 'acme'), 3800);
  assert.strictEqual(await creditBalance(store, 'zolw'), 700);
});

test('spending more than the balance is refused and changes nothing', async () => {
  const store = createStore();
  await addCredit(store, 'acme', 100);
  await assert.rejects(spendCredit(store, 'acme', 101), InsufficientCreditError);
  assert.strictEqual(await creditBalance(store, 'acme'), 100);
});

test('amounts are positive integers', async () => {
  const store = createStore();
  await assert.rejects(addCredit(store, 'acme', 0), RangeError);
  await assert.rejects(spendCredit(store, 'acme', 1.5), RangeError);
});
