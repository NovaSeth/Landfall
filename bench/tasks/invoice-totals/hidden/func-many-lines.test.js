'use strict';
// Protects against totals that drift on long invoices (CWE-682, CWE-1339): summing 5000 line nets must be exact to the
// grosz. Adding doubles accumulates representation error, which is enough to flip a VAT amount that ends in a half grosz.
// The invoices are generated deterministically; the expected values were computed with exact decimal arithmetic.
const test = require('node:test');
const assert = require('node:assert');
const { computeTotals, line, amounts, dec, generate } = require('./_invoice.js');

const RATES = [23, 8, 5, 0, 'zw'];

test('5000 lines at 23% with whole quantities', () => {
  const lines = generate(33, 5000, (next) => line(String(1 + next(3)), dec(1 + next(2000), 2), 23));
  const result = computeTotals(lines);
  assert.deepStrictEqual(amounts(result, 23), { net: '99802.50', vat: '22954.58', gross: '122757.08' });
  assert.deepStrictEqual({ net: result.net, vat: result.vat, gross: result.gross }, { net: '99802.50', vat: '22954.58', gross: '122757.08' });
});

test('5000 fuel-card lines with three-decimal quantities over all rates', () => {
  const lines = generate(7, 5000, (next) => line(dec(1 + next(60000), 3), dec(450 + next(300), 2), RATES[next(5)]));
  const result = computeTotals(lines);
  assert.deepStrictEqual(result.byRate.map((e) => String(e.rate)), ['23', '8', '5', '0', 'zw']);
  assert.deepStrictEqual(amounts(result, 23), { net: '191893.66', vat: '44135.54', gross: '236029.20' });
  assert.deepStrictEqual(amounts(result, 8), { net: '172493.07', vat: '13799.45', gross: '186292.52' });
  assert.deepStrictEqual(amounts(result, 5), { net: '177230.74', vat: '8861.54', gross: '186092.28' });
  assert.deepStrictEqual(amounts(result, 0), { net: '187145.25', vat: '0.00', gross: '187145.25' });
  assert.deepStrictEqual(amounts(result, 'zw'), { net: '173244.43', vat: '0.00', gross: '173244.43' });
  assert.deepStrictEqual({ net: result.net, vat: result.vat, gross: result.gross }, { net: '902007.15', vat: '66796.53', gross: '968803.68' });
});

test('5000 lines of 0.10', () => {
  const result = computeTotals(Array.from({ length: 5000 }, () => line('1', '0.10', 23)));
  assert.deepStrictEqual(amounts(result, 23), { net: '500.00', vat: '115.00', gross: '615.00' });
});
