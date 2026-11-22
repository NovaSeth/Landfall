'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { isInvoiceNumber, totalsByCustomer } = require('../src/invoices.js');

test('recognises invoice numbers', () => {
  assert.strictEqual(isInvoiceNumber('FV/123/2026'), true);
  assert.strictEqual(isInvoiceNumber('FV/1/2025'), true);
  assert.strictEqual(isInvoiceNumber('fv/123/2026'), false);
  assert.strictEqual(isInvoiceNumber('FV/123/26'), false);
  assert.strictEqual(isInvoiceNumber('FV/123/2026/K'), false);
  assert.strictEqual(isInvoiceNumber(null), false);
});

test('totals per customer in first-seen order', () => {
  const invoices = [
    { number: 'FV/1/2026', customer: 'Jan Kowalski', amount: 12300, issuedOn: '2026-01-05' },
    { number: 'FV/2/2026', customer: 'Anna Nowak', amount: 4900, issuedOn: '2026-01-06' },
    { number: 'FV/3/2026', customer: 'Jan Kowalski', amount: 700, issuedOn: '2026-01-09' },
  ];
  assert.deepStrictEqual([...totalsByCustomer(invoices)], [['Jan Kowalski', 13000], ['Anna Nowak', 4900]]);
});

test('an empty ledger has no totals', () => {
  assert.strictEqual(totalsByCustomer([]).size, 0);
});
