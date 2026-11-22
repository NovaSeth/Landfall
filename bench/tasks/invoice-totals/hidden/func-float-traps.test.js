'use strict';
// Protects against binary floating point in money arithmetic (CWE-682, CWE-1339): products whose exact value ends in a
// half grosz, but whose IEEE 754 double is slightly below it (1.005 is stored as 1.00499...), must still round up.
// Includes three-decimal quantities. Lines use the 0% rate so only the line net is under test.
const test = require('node:test');
const assert = require('node:assert');
const { computeTotals, line, amounts } = require('./_invoice.js');

const cases = [
  // quantity, unit price, exact product -> line net
  ['0.5', '2.01', '1.01'], // 1.005
  ['1.5', '0.41', '0.62'], // 0.615
  ['2.5', '1.07', '2.68'], // 2.675
  ['1.115', '3.00', '3.35'], // 3.345
  ['100', '4.35', '435.00'], // 434.99999999999994 as a double
  ['0.5', '0.29', '0.15'], // 0.145
  ['1.5', '0.15', '0.23'], // 0.225
  ['0.5', '8.03', '4.02'], // 4.015
  ['2.005', '1.00', '2.01'], // 2.005
  ['0.333', '3.00', '1.00'], // 0.999
  ['1.125', '0.01', '0.01'], // 0.01125
  ['12.345', '10.01', '123.57'], // 123.57345
];

for (const [quantity, unitPrice, expected] of cases) {
  test(`${quantity} x ${unitPrice} is ${expected}`, () => {
    const result = computeTotals([line(quantity, unitPrice, 0)]);
    assert.deepStrictEqual(amounts(result, 0), { net: expected, vat: '0.00', gross: expected });
    assert.strictEqual(result.net, expected);
  });
}

test('0.10 plus 0.20 is 0.30, and its 5% VAT is 0.02', () => {
  const result = computeTotals([line('1', '0.10', 5), line('1', '0.20', 5)]);
  assert.deepStrictEqual(amounts(result, 5), { net: '0.30', vat: '0.02', gross: '0.32' });
});
