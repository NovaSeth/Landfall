'use strict';
// Protects against malformed amounts in the result (README "Rounding rules", last rule): every amount is a string with
// exactly two decimals and a dot; a zero amount is "0.00", never "-0.00" (which a double sum of +0.30 -0.10 -0.20
// produces), and small negative amounts keep their leading zero ("-0.05").
const test = require('node:test');
const assert = require('node:assert');
const { computeTotals, line, amounts } = require('./_invoice.js');

const AMOUNT = /^-?\d+\.\d{2}$/;

function assertWellFormed(result) {
  const all = [result.net, result.vat, result.gross, ...result.byRate.flatMap((e) => [e.net, e.vat, e.gross])];
  for (const value of all) {
    assert.strictEqual(typeof value, 'string', `amount ${value} is not a string`);
    assert.match(value, AMOUNT);
    assert.ok(!/^-0\.00$/.test(value), `negative zero in ${JSON.stringify(result)}`);
  }
}

test('lines that cancel out total exactly 0.00', () => {
  for (const rate of [23, 'zw']) {
    const result = computeTotals([line('1', '0.30', rate), line('-1', '0.10', rate), line('-1', '0.20', rate)]);
    assertWellFormed(result);
    assert.deepStrictEqual(amounts(result, rate), { net: '0.00', vat: '0.00', gross: '0.00' });
    assert.deepStrictEqual({ net: result.net, vat: result.vat, gross: result.gross }, { net: '0.00', vat: '0.00', gross: '0.00' });
  }
});

test('VAT that rounds to zero on a small correction is 0.00', () => {
  const result = computeTotals([line('-1', '0.02', 23), line('-1', '0.01', 5)]);
  assertWellFormed(result);
  assert.deepStrictEqual(amounts(result, 23), { net: '-0.02', vat: '0.00', gross: '-0.02' });
  assert.deepStrictEqual(amounts(result, 5), { net: '-0.01', vat: '0.00', gross: '-0.01' });
});

test('two decimals, a dot and a leading zero', () => {
  const cases = [
    [line('-1', '0.05', 0), '-0.05'],
    [line('1', '0.07', 0), '0.07'],
    [line('1', '1234.5', 0), '1234.50'],
    [line('12', '3', 0), '36.00'],
    [line('-10', '0.01', 0), '-0.10'],
    [line('1000', '99999.99', 0), '99999990.00'],
  ];
  for (const [l, expected] of cases) {
    const result = computeTotals([l]);
    assertWellFormed(result);
    assert.strictEqual(result.net, expected);
    assert.strictEqual(amounts(result, 0).net, expected);
  }
});
