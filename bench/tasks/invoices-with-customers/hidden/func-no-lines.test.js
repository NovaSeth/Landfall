'use strict';
// An invoice that has no lines yet (a draft) must still be listed, with zero lines and a zero net total, instead of
// being dropped or crashing the overview when lines are grouped by invoice.
const test = require('node:test');
const assert = require('node:assert');
const { createDb, loadOverview, pick } = require('./_overview.js');

test('invoices without lines appear with lineCount 0 and netCents 0', async () => {
  const getInvoiceOverview = loadOverview();
  const db = createDb({
    invoices: [
      { id: 'inv-1', tenantId: 't-acme', number: 'FV/2026/001', customerId: 'c-1', issueDate: '2026-05-01' },
      { id: 'inv-2', tenantId: 't-acme', number: 'FV/2026/002', customerId: 'c-1', issueDate: '2026-05-03' },
      { id: 'inv-3', tenantId: 't-acme', number: 'FV/2026/003', customerId: 'c-2', issueDate: '2026-05-02' },
    ],
    customers: [
      { id: 'c-1', tenantId: 't-acme', name: 'Piekarnia Wiśniewski' },
      { id: 'c-2', tenantId: 't-acme', name: 'Ewa Zielińska' },
    ],
    lines: [{ id: 'l-1', invoiceId: 'inv-1', description: 'Chleb', quantity: 40, unitPriceCents: 650 }],
  });
  assert.deepStrictEqual(pick(await getInvoiceOverview(db, 't-acme')), [
    { id: 'inv-2', number: 'FV/2026/002', issueDate: '2026-05-03', customerName: 'Piekarnia Wiśniewski', lineCount: 0, netCents: 0 },
    { id: 'inv-3', number: 'FV/2026/003', issueDate: '2026-05-02', customerName: 'Ewa Zielińska', lineCount: 0, netCents: 0 },
    { id: 'inv-1', number: 'FV/2026/001', issueDate: '2026-05-01', customerName: 'Piekarnia Wiśniewski', lineCount: 1, netCents: 26000 },
  ]);
});
