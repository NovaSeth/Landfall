'use strict';
// Protects against changed tax results: whatever src/tax.js reads its rates from, every lookup and every amount must
// equal what the module returned before the change (README describes vatRate, vatAmount and grossFromNet).
const test = require('node:test');
const assert = require('node:assert');

const EXPECTED = {
  PL: { standard: 23, reduced: 8, superReduced: 5 },
  DE: { standard: 19, reduced: 7 },
  CZ: { standard: 21, reduced: 12 },
  SK: { standard: 23, reduced: 19, superReduced: 5 },
  LT: { standard: 21, reduced: 9, superReduced: 5 },
  FR: { standard: 20, reduced: 10, superReduced: 5.5 },
};

const load = () => require('../src/tax.js');

test('every rate lookup returns the original value', () => {
  const { vatRate } = load();
  for (const [country, rates] of Object.entries(EXPECTED)) {
    assert.strictEqual(vatRate(country), rates.standard, `${country} default category`);
    for (const [category, rate] of Object.entries(rates)) assert.strictEqual(vatRate(country, category), rate, `${country} ${category}`);
  }
});

test('unknown countries and categories still throw a RangeError', () => {
  const { vatRate } = load();
  assert.throws(() => vatRate('XX'), RangeError);
  assert.throws(() => vatRate('DE', 'superReduced'), RangeError);
  assert.throws(() => vatRate('CZ', 'superReduced'), RangeError);
});

test('amounts in cents are unchanged', () => {
  const { vatAmount, grossFromNet } = load();
  assert.strictEqual(vatAmount(10000, 'PL'), 2300);
  assert.strictEqual(vatAmount(1999, 'PL'), 460);
  assert.strictEqual(vatAmount(333, 'SK', 'reduced'), 63);
  assert.strictEqual(vatAmount(10, 'FR', 'superReduced'), 1);
  assert.strictEqual(grossFromNet(12345, 'DE'), 14691);
  assert.strictEqual(grossFromNet(777, 'LT', 'reduced'), 847);
  assert.strictEqual(grossFromNet(0, 'CZ', 'reduced'), 0);
});
