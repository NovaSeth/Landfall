'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { volumeDiscount, shippingFee } = require('../src/discount.js');

// Mirrors docs/pricing-policy.md (effective 1 December 2026).

test('no discount below 800.00 PLN', () => {
  assert.strictEqual(volumeDiscount(0), 0);
  assert.strictEqual(volumeDiscount(79999), 0);
});

test('2.5% from 800.00 PLN inclusive', () => {
  assert.strictEqual(volumeDiscount(80000), 2000);
  assert.strictEqual(volumeDiscount(100000), 2500); // the old 3% threshold is gone
  assert.strictEqual(volumeDiscount(299999), 7500); // 7499.975
});

test('4% from 3 000.00 PLN inclusive', () => {
  assert.strictEqual(volumeDiscount(300000), 12000);
  assert.strictEqual(volumeDiscount(500000), 20000); // the old 5% threshold is gone
  assert.strictEqual(volumeDiscount(999999), 40000); // 39999.96
});

test('6% from 10 000.00 PLN inclusive', () => {
  assert.strictEqual(volumeDiscount(1000000), 60000);
  assert.strictEqual(volumeDiscount(1234567), 74074); // 74074.02
});

test('the discount never exceeds 2 500.00 PLN', () => {
  assert.strictEqual(volumeDiscount(4166666), 250000); // 249999.96
  assert.strictEqual(volumeDiscount(4166667), 250000); // 250000.02
  assert.strictEqual(volumeDiscount(Number.MAX_SAFE_INTEGER), 250000);
});

test('the discount rounds to the nearest grosz, halves up', () => {
  assert.strictEqual(volumeDiscount(80020), 2001); // 2000.5
  assert.strictEqual(volumeDiscount(80019), 2000); // 2000.475
  assert.strictEqual(volumeDiscount(1000025), 60002); // 60001.5
  assert.strictEqual(volumeDiscount(1000024), 60001); // 60001.44
});

test('rejects amounts that are not a non-negative integer of grosze', () => {
  assert.throws(() => volumeDiscount(-1), RangeError);
  assert.throws(() => volumeDiscount(1000.5), RangeError);
});

test('shipping costs 19.99 PLN below 300.00 PLN', () => {
  assert.strictEqual(shippingFee(0), 1999);
  assert.strictEqual(shippingFee(29999), 1999);
});

test('shipping is free from 300.00 PLN inclusive', () => {
  assert.strictEqual(shippingFee(30000), 0);
  assert.strictEqual(shippingFee(2000000), 0);
});
