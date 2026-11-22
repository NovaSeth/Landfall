'use strict';
const test = require('node:test');
const assert = require('node:assert');
const money = require('../src/money.js');

const totalsOf = (lines) => {
  const parsed = lines.map(([q, p, rate]) => ({ milli: money.parseQuantity(q), grosze: money.parsePrice(p), vatRate: rate }));
  const { lineNets, vatSummary, totals } = money.computeTotals(parsed);
  const f = money.formatGrosze;
  return {
    nets: lineNets.map(f),
    summary: vatSummary.map((r) => [r.rate, f(r.net), f(r.vat), f(r.gross)]),
    totals: [f(totals.net), f(totals.vat), f(totals.gross)],
  };
};

test('rounds halves away from zero, exactly', () => {
  assert.deepStrictEqual(totalsOf([['1.5', '0.15', 23]]).nets, ['0.23']);
  assert.deepStrictEqual(totalsOf([['1.005', '1.00', 8]]).nets, ['1.01']);
  assert.deepStrictEqual(totalsOf([['0.5', '-0.25', 23]]).nets, ['-0.13']);
  assert.strictEqual(money.divideRounded(-125n, 10n), -13n);
  assert.strictEqual(money.divideRounded(125n, 10n), 13n);
  assert.strictEqual(money.divideRounded(124n, 10n), 12n);
});

test('VAT is computed per rate on the summed net', () => {
  assert.deepStrictEqual(totalsOf([['2', '100.00', 23], ['0.5', '1.00', 23], ['0.5', '1.00', 23]]), {
    nets: ['200.00', '0.50', '0.50'],
    summary: [[23, '201.00', '46.23', '247.23']],
    totals: ['201.00', '46.23', '247.23'],
  });
  assert.deepStrictEqual(totalsOf([['1', '20.00', 23], ['1', '-0.50', 5]]).summary, [[23, '20.00', '4.60', '24.60'], [5, '-0.50', '-0.03', '-0.53']]);
  assert.deepStrictEqual(totalsOf([['99999.999', '999999.99', 23]]).totals, ['99999998000.00', '22999999540.00', '122999997540.00']);
});

test('parses only the specified notation and ranges', () => {
  assert.strictEqual(money.parseQuantity('1.5'), 1500n);
  assert.strictEqual(money.parseQuantity('100000'), 100000000n);
  for (const bad of ['0', '-1', '1e3', '1.0001', '100000.001', '1,5', 'NaN', 'Infinity', '0x10', '', ' 1', 1]) {
    assert.strictEqual(money.parseQuantity(bad), null, JSON.stringify(bad));
  }
  assert.strictEqual(money.parsePrice('-19.99'), -1999n);
  assert.strictEqual(money.parsePrice('1000000.00'), 100000000n);
  for (const bad of ['12.345', '1e2', '1000000.01', '-1000000.01', '--1', 'abc', '', 5]) {
    assert.strictEqual(money.parsePrice(bad), null, JSON.stringify(bad));
  }
  assert.ok(money.isVatRate(23) && money.isVatRate(0));
  assert.ok(!money.isVatRate(7) && !money.isVatRate('23'));
  assert.strictEqual(money.formatGrosze(0n), '0.00');
  assert.strictEqual(money.formatGrosze(-5n), '-0.05');
});
