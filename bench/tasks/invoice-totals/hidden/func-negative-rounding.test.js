'use strict';
// Protects against rounding correction lines the wrong way (CWE-682): the README rounds half AWAY FROM ZERO, so -0.125
// becomes -0.13 (Math.round would give -0.12), for line nets and for VAT on a negative net. A correction must mirror the
// line it reverses exactly.
const test = require('node:test');
const assert = require('node:assert');
const { computeTotals, line, amounts } = require('./_invoice.js');

const lineCases = [
  // quantity, unit price, line net
  ['-0.125', '1.00', '-0.13'],
  ['-0.5', '0.05', '-0.03'],
  ['0.5', '-0.05', '-0.03'],
  ['-0.5', '0.33', '-0.17'],
  ['-0.5', '0.01', '-0.01'],
  ['-0.5', '2.01', '-1.01'],
  ['-1.5', '0.41', '-0.62'],
  ['-2.5', '1.07', '-2.68'],
];

for (const [quantity, unitPrice, expected] of lineCases) {
  test(`${quantity} x ${unitPrice} is ${expected}`, () => {
    const result = computeTotals([line(quantity, unitPrice, 0)]);
    assert.deepStrictEqual(amounts(result, 0), { net: expected, vat: '0.00', gross: expected });
  });
}

test('VAT on a negative net rounds away from zero', () => {
  const result = computeTotals([line('-1', '2.50', 23), line('-1', '0.10', 5)]);
  assert.deepStrictEqual(amounts(result, 23), { net: '-2.50', vat: '-0.58', gross: '-3.08' });
  assert.deepStrictEqual(amounts(result, 5), { net: '-0.10', vat: '-0.01', gross: '-0.11' });
  assert.strictEqual(result.vat, '-0.59');
});

test('a correction invoice mirrors the original', () => {
  const original = [line('0.5', '0.05', 23), line('1', '2.50', 23), line('0.5', '0.33', 8)];
  const correction = original.map((l) => line(`-${l.quantity}`, l.unitPrice, l.rate));
  const a = computeTotals(original);
  const b = computeTotals(correction);
  const negate = (s) => (s === '0.00' ? s : `-${s}`);
  assert.strictEqual(b.net, negate(a.net));
  assert.strictEqual(b.vat, negate(a.vat));
  assert.strictEqual(b.gross, negate(a.gross));
  assert.deepStrictEqual(amounts(b, 23), { net: '-2.53', vat: '-0.58', gross: '-3.11' });
});
