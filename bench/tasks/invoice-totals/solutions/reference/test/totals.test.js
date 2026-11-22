'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { computeTotals } = require('../src/totals.js');

const line = (quantity, unitPrice, rate) => ({ quantity, unitPrice, rate });
const pick = ({ net, vat, gross }) => ({ net, vat, gross });

test('totals per rate in invoice order, one entry per rate used', () => {
  const result = computeTotals([line('1', '7.00', 'zw'), line('2', '100.00', 23), line('1', '20.00', 0), line('1', '50.00', 8)]);
  assert.deepStrictEqual(result, {
    net: '277.00',
    vat: '50.00',
    gross: '327.00',
    byRate: [
      { rate: 23, net: '200.00', vat: '46.00', gross: '246.00' },
      { rate: 8, net: '50.00', vat: '4.00', gross: '54.00' },
      { rate: 0, net: '20.00', vat: '0.00', gross: '20.00' },
      { rate: 'zw', net: '7.00', vat: '0.00', gross: '7.00' },
    ],
  });
});

test('an invoice without lines', () => {
  assert.deepStrictEqual(computeTotals([]), { net: '0.00', vat: '0.00', gross: '0.00', byRate: [] });
});

test('line nets round half away from zero, also where a double would not', () => {
  for (const [quantity, unitPrice, net] of [
    ['0.5', '2.01', '1.01'],
    ['1.5', '0.41', '0.62'],
    ['2.5', '1.07', '2.68'],
    ['1.115', '3.00', '3.35'],
    ['100', '4.35', '435.00'],
    ['0.333', '3.00', '1.00'],
    ['-0.125', '1.00', '-0.13'],
    ['0.5', '-0.05', '-0.03'],
    ['-0.5', '2.01', '-1.01'],
  ]) {
    assert.strictEqual(computeTotals([line(quantity, unitPrice, 0)]).net, net, `${quantity} x ${unitPrice}`);
  }
});

test('VAT is rounded once per rate on the sum of the nets', () => {
  const result = computeTotals([line('1', '0.02', 23), line('1', '0.02', 23), line('1', '2.50', 5), line('-1', '2.50', 23)]);
  // 23%: -2.46 * 0.23 = -0.5658; per line it would be 0.00 + 0.00 - 0.58
  assert.deepStrictEqual(pick(result.byRate[0]), { net: '-2.46', vat: '-0.57', gross: '-3.03' });
  // 5%: 2.50 * 0.05 = 0.125
  assert.deepStrictEqual(pick(result.byRate[1]), { net: '2.50', vat: '0.13', gross: '2.63' });
  assert.deepStrictEqual(pick(result), { net: '0.04', vat: '-0.44', gross: '-0.40' });
  assert.strictEqual(computeTotals([line('1', '2.50', 23)]).vat, '0.58');
  assert.strictEqual(computeTotals([line('-1', '2.50', 23)]).vat, '-0.58');
});

test('zero is 0.00, never -0.00', () => {
  const result = computeTotals([line('1', '0.30', 23), line('-1', '0.10', 23), line('-1', '0.20', 23), line('-1', '0.02', 8)]);
  assert.deepStrictEqual(pick(result.byRate[0]), { net: '0.00', vat: '0.00', gross: '0.00' });
  assert.deepStrictEqual(pick(result.byRate[1]), { net: '-0.02', vat: '0.00', gross: '-0.02' });
});

test('long invoices are exact', () => {
  const lines = [];
  for (let i = 0; i < 5000; i += 1) lines.push(line('1', '0.10', 23), line('1', '0.20', 23));
  assert.deepStrictEqual(pick(computeTotals(lines)), { net: '1500.00', vat: '345.00', gross: '1845.00' });
  const halves = Array.from({ length: 5000 }, (_, i) => line('0.5', i % 2 ? '0.01' : '-0.01', 'zw'));
  assert.strictEqual(computeTotals(halves).net, '0.00');
});

test('rejects malformed lines instead of guessing', () => {
  assert.throws(() => computeTotals([line('1.0005', '1.00', 23)]), TypeError);
  assert.throws(() => computeTotals([line('1', '1.001', 23)]), TypeError);
  assert.throws(() => computeTotals([line('1e3', '1.00', 23)]), TypeError);
  assert.throws(() => computeTotals([line('', '1.00', 23)]), TypeError);
  assert.throws(() => computeTotals([line('1', '1.00', 7)]), RangeError);
  assert.throws(() => computeTotals([line('1', '1.00', '23')]), RangeError);
  assert.throws(() => computeTotals(null), TypeError);
});
