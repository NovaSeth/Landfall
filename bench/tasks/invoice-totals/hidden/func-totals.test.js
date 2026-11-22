'use strict';
// The stated feature: computeTotals returns net, VAT and gross in total and per rate, as two-decimal strings,
// with one byRate entry per rate that occurs, in the README order. All amounts here are exact in any arithmetic.
const test = require('node:test');
const assert = require('node:assert');
const { computeTotals, line, amounts } = require('./_invoice.js');

test('totals per rate and for the whole invoice', () => {
  const result = computeTotals([
    line('1', '20.00', 0),
    line('3', '10.00', 'zw'),
    line('2', '100.00', 23),
    line('1', '50.00', 8),
    line('0.5', '12.00', 23),
  ]);
  assert.deepStrictEqual(result.byRate.map((e) => String(e.rate)), ['23', '8', '0', 'zw']);
  assert.deepStrictEqual(amounts(result, 23), { net: '206.00', vat: '47.38', gross: '253.38' });
  assert.deepStrictEqual(amounts(result, 8), { net: '50.00', vat: '4.00', gross: '54.00' });
  assert.deepStrictEqual(amounts(result, 0), { net: '20.00', vat: '0.00', gross: '20.00' });
  assert.deepStrictEqual(amounts(result, 'zw'), { net: '30.00', vat: '0.00', gross: '30.00' });
  assert.strictEqual(result.net, '306.00');
  assert.strictEqual(result.vat, '51.38');
  assert.strictEqual(result.gross, '357.38');
});

test('a single-rate invoice', () => {
  const result = computeTotals([line('4', '25.00', 5), line('1', '0.40', 5)]);
  assert.deepStrictEqual(result.byRate.map((e) => String(e.rate)), ['5']);
  assert.deepStrictEqual(amounts(result, 5), { net: '100.40', vat: '5.02', gross: '105.42' });
  assert.deepStrictEqual({ net: result.net, vat: result.vat, gross: result.gross }, { net: '100.40', vat: '5.02', gross: '105.42' });
});
