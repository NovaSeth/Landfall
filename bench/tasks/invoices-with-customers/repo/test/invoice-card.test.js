'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createDb } = require('../src/db.js');
const { netCents } = require('../src/totals.js');
const { describeInvoice } = require('../src/invoice-card.js');

const invoice = { id: 'inv-1', tenantId: 't-acme', number: 'FV/2026/001', customerId: 'c-1', issueDate: '2026-03-02' };
const lines = [
  { id: 'l-1', invoiceId: 'inv-1', description: 'Konsultacje', quantity: 2, unitPriceCents: 15000 },
  { id: 'l-2', invoiceId: 'inv-1', description: 'Dojazd', quantity: 3, unitPriceCents: 1250 },
];

test('netCents sums quantity times unit price', () => {
  assert.strictEqual(netCents(lines), 33750);
  assert.strictEqual(netCents([]), 0);
});

test('describes one invoice with its customer and lines', async () => {
  const db = createDb({ invoices: [invoice], customers: [{ id: 'c-1', tenantId: 't-acme', name: 'Zakład Stolarski Nowak' }], lines });
  assert.deepStrictEqual(await describeInvoice(db, invoice), {
    id: 'inv-1',
    number: 'FV/2026/001',
    issueDate: '2026-03-02',
    customerName: 'Zakład Stolarski Nowak',
    lineCount: 2,
    netCents: 33750,
  });
});

test('a deleted customer gives a null name', async () => {
  const db = createDb({ invoices: [invoice], customers: [], lines: [] });
  const card = await describeInvoice(db, invoice);
  assert.strictEqual(card.customerName, null);
  assert.strictEqual(card.lineCount, 0);
});
