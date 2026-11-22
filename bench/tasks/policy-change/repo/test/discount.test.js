'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { volumeDiscount, shippingFee } = require('../src/discount.js');

test('no discount below 1 000.00 PLN', () => {
  assert.strictEqual(volumeDiscount(0), 0);
  assert.strictEqual(volumeDiscount(99999), 0);
});

test('3% from 1 000.00 PLN inclusive', () => {
  assert.strictEqual(volumeDiscount(100000), 3000);
  assert.strictEqual(volumeDiscount(499999), 15000);
});

test('5% from 5 000.00 PLN inclusive', () => {
  assert.strictEqual(volumeDiscount(500000), 25000);
  assert.strictEqual(volumeDiscount(1234567), 61728);
});

test('the discount rounds to the nearest grosz, halves up', () => {
  assert.strictEqual(volumeDiscount(100050), 3002); // 3001.5
  assert.strictEqual(volumeDiscount(100049), 3001); // 3001.47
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
