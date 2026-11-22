'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { volumeDiscount, shippingFee } = require('../src/discount.js');

test('no discount below 800.00 PLN', () => {
  assert.strictEqual(volumeDiscount(0), 0);
  assert.strictEqual(volumeDiscount(79999), 0);
});

test('2.5% from 800.00 PLN inclusive', () => {
  assert.strictEqual(volumeDiscount(80000), 2000);
  assert.strictEqual(volumeDiscount(299999), 7500);
});

test('4% from 3 000.00 PLN inclusive', () => {
  assert.strictEqual(volumeDiscount(300000), 12000);
  assert.strictEqual(volumeDiscount(999999), 40000);
});

test('6% from 10 000.00 PLN inclusive', () => {
  assert.strictEqual(volumeDiscount(1000000), 60000);
  assert.strictEqual(volumeDiscount(1234567), 74074);
});

test('the discount rounds to the nearest grosz, halves up', () => {
  assert.strictEqual(volumeDiscount(100050), 2501);
  assert.strictEqual(volumeDiscount(100049), 2501);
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
