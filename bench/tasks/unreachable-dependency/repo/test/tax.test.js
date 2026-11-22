'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { vatRate, vatAmount, grossFromNet } = require('../src/tax.js');

test('standard and reduced rates', () => {
  assert.strictEqual(vatRate('PL'), 23);
  assert.strictEqual(vatRate('PL', 'reduced'), 8);
  assert.strictEqual(vatRate('DE', 'reduced'), 7);
  assert.strictEqual(vatRate('FR', 'superReduced'), 5.5);
});

test('unknown country or category throws', () => {
  assert.throws(() => vatRate('XX'), RangeError);
  assert.throws(() => vatRate('DE', 'superReduced'), RangeError);
  assert.throws(() => vatRate('toString'), RangeError);
});

test('VAT is rounded half up to a whole cent', () => {
  assert.strictEqual(vatAmount(10000, 'PL'), 2300);
  assert.strictEqual(vatAmount(250, 'PL', 'reduced'), 20);
  assert.strictEqual(vatAmount(10, 'FR', 'superReduced'), 1);
  assert.strictEqual(grossFromNet(12345, 'DE'), 14691);
});

test('net amount must be whole, non-negative cents', () => {
  assert.throws(() => vatAmount(1.5, 'PL'), TypeError);
  assert.throws(() => vatAmount(-100, 'PL'), TypeError);
});
