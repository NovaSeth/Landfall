'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { invoiceTotals } = require('../src/invoice.js');

test('totals of a Polish invoice with two rates', () => {
  const totals = invoiceTotals([{ netCents: 10000 }, { netCents: 5000, category: 'reduced' }, { netCents: 1999 }], 'PL');
  assert.deepStrictEqual(totals, {
    netCents: 16999,
    vatCents: 2300 + 400 + 460,
    grossCents: 16999 + 3160,
    byRate: { 23: 2760, 8: 400 },
  });
});

test('an empty invoice is all zeros', () => {
  assert.deepStrictEqual(invoiceTotals([], 'DE'), { netCents: 0, vatCents: 0, grossCents: 0, byRate: {} });
});
