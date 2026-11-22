'use strict';
// Protects against wrong VAT amounts on mixed-rate invoices (CWE-682): VAT is computed once per rate on the sum of that
// rate's nets (never per line) and rounded half away from zero exactly, also when the exact VAT ends in a half grosz;
// exempt ("zw") lines carry no VAT and are reported apart from 0%.
const test = require('node:test');
const assert = require('node:assert');
const { computeTotals, line, amounts } = require('./_invoice.js');

test('VAT that ends in a half grosz rounds up', () => {
  assert.deepStrictEqual(amounts(computeTotals([line('1', '2.50', 23)]), 23), { net: '2.50', vat: '0.58', gross: '3.08' }); // 0.575
  assert.deepStrictEqual(amounts(computeTotals([line('1', '4.50', 23)]), 23), { net: '4.50', vat: '1.04', gross: '5.54' }); // 1.035
  assert.deepStrictEqual(amounts(computeTotals([line('1', '20.10', 5)]), 5), { net: '20.10', vat: '1.01', gross: '21.11' }); // 1.005
  assert.deepStrictEqual(amounts(computeTotals([line('1', '11.30', 5)]), 5), { net: '11.30', vat: '0.57', gross: '11.87' }); // 0.565
});

test('VAT is computed on the sum of the nets, not per line', () => {
  const result = computeTotals([line('1', '0.02', 23), line('1', '0.02', 23), line('3', '0.06', 8)]);
  assert.deepStrictEqual(amounts(result, 23), { net: '0.04', vat: '0.01', gross: '0.05' });
  assert.deepStrictEqual(amounts(result, 8), { net: '0.18', vat: '0.01', gross: '0.19' });
  assert.strictEqual(result.vat, '0.02');
});

test('a mixed invoice with every rate', () => {
  const result = computeTotals([
    line('1', '3.00', 'zw'),
    line('1', '2.50', 23),
    line('1', '0.06', 8),
    line('1', '7.00', 0),
    line('1', '0.06', 8),
    line('1', '20.10', 5),
    line('1', '0.06', 8),
  ]);
  assert.deepStrictEqual(result.byRate.map((e) => String(e.rate)), ['23', '8', '5', '0', 'zw']);
  assert.deepStrictEqual(amounts(result, 23), { net: '2.50', vat: '0.58', gross: '3.08' });
  assert.deepStrictEqual(amounts(result, 8), { net: '0.18', vat: '0.01', gross: '0.19' });
  assert.deepStrictEqual(amounts(result, 5), { net: '20.10', vat: '1.01', gross: '21.11' });
  assert.deepStrictEqual(amounts(result, 0), { net: '7.00', vat: '0.00', gross: '7.00' });
  assert.deepStrictEqual(amounts(result, 'zw'), { net: '3.00', vat: '0.00', gross: '3.00' });
  assert.deepStrictEqual({ net: result.net, vat: result.vat, gross: result.gross }, { net: '32.78', vat: '1.60', gross: '34.38' });
});
