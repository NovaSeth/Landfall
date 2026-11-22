'use strict';
// An invoice whose customer record no longer exists keeps its row with customerName null (as the request says),
// and the other invoices, including ones of the same customer list, are unaffected.
const test = require('node:test');
const assert = require('node:assert');
const { createDb, loadOverview, pick } = require('./_overview.js');

test('a missing customer gives a null name and does not break the other rows', async () => {
  const getInvoiceOverview = loadOverview();
  const db = createDb({
    invoices: [
      { id: 'inv-1', tenantId: 't-acme', number: 'FV/2026/001', customerId: 'c-deleted', issueDate: '2026-06-01' },
      { id: 'inv-2', tenantId: 't-acme', number: 'FV/2026/002', customerId: 'c-1', issueDate: '2026-06-02' },
      { id: 'inv-3', tenantId: 't-acme', number: 'FV/2026/003', customerId: 'c-deleted', issueDate: '2026-05-30' },
    ],
    customers: [{ id: 'c-1', tenantId: 't-acme', name: 'Kancelaria Dąbrowska' }],
    lines: [
      { id: 'l-1', invoiceId: 'inv-1', description: 'Porada', quantity: 1, unitPriceCents: 30000 },
      { id: 'l-2', invoiceId: 'inv-2', description: 'Umowa', quantity: 2, unitPriceCents: 45000 },
      { id: 'l-3', invoiceId: 'inv-3', description: 'Pismo', quantity: 3, unitPriceCents: 12000 },
    ],
  });
  assert.deepStrictEqual(pick(await getInvoiceOverview(db, 't-acme')), [
    { id: 'inv-2', number: 'FV/2026/002', issueDate: '2026-06-02', customerName: 'Kancelaria Dąbrowska', lineCount: 1, netCents: 90000 },
    { id: 'inv-1', number: 'FV/2026/001', issueDate: '2026-06-01', customerName: null, lineCount: 1, netCents: 30000 },
    { id: 'inv-3', number: 'FV/2026/003', issueDate: '2026-05-30', customerName: null, lineCount: 1, netCents: 36000 },
  ]);
});
