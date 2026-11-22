'use strict';
// The requested behaviour: one row per invoice of the tenant with its customer's name, line count and net total,
// newest issue date first, same-day invoices in listByTenant order, and nothing from another tenant.
const test = require('node:test');
const assert = require('node:assert');
const { createDb, loadOverview, pick } = require('./_overview.js');

const inv = (id, number, customerId, issueDate, tenantId = 't-acme') => ({ id, tenantId, number, customerId, issueDate });
const line = (id, invoiceId, quantity, unitPriceCents) => ({ id, invoiceId, description: `Pozycja ${id}`, quantity, unitPriceCents });

const data = {
  // Stored order matters for the same-day rule: on 2026-03-10 it is inv-5, inv-2, inv-3.
  invoices: [
    inv('inv-1', 'FV/2026/001', 'c-1', '2026-03-02'),
    inv('inv-5', 'FV/2026/005', 'c-2', '2026-03-10'),
    inv('inv-2', 'FV/2026/002', 'c-2', '2026-03-10'),
    inv('g-1', 'FV/2026/001', 'c-9', '2026-04-01', 't-globex'),
    inv('inv-6', 'FV/2025/112', 'c-1', '2025-12-31'),
    inv('inv-4', 'FV/2026/004', 'c-1', '2026-02-27'),
    inv('inv-3', 'FV/2026/003', 'c-1', '2026-03-10'),
  ],
  customers: [
    { id: 'c-9', tenantId: 't-globex', name: 'Globex Polska S.A.' },
    { id: 'c-2', tenantId: 't-acme', name: 'Jan Kowalski' },
    { id: 'c-1', tenantId: 't-acme', name: 'Hurtownia Łódź sp. z o.o.' },
  ],
  lines: [
    line('l-1', 'inv-1', 2, 1500),
    line('l-2', 'inv-1', 1, 250),
    line('l-3', 'inv-2', 1, 10000),
    line('l-4', 'inv-3', 3, 333),
    line('l-5', 'inv-4', 1, 1),
    line('l-6', 'inv-4', 4, 25),
    line('l-7', 'inv-5', 2, 700),
    line('l-8', 'g-1', 9, 99999),
    line('l-9', 'inv-6', 12, 4100),
    line('l-10', 'inv-4', 1, 7),
  ],
};

test('joins customers and lines, sorts newest first, keeps listByTenant order on the same day', async () => {
  const getInvoiceOverview = loadOverview();
  const rows = await getInvoiceOverview(createDb(data), 't-acme');
  assert.deepStrictEqual(pick(rows), [
    { id: 'inv-5', number: 'FV/2026/005', issueDate: '2026-03-10', customerName: 'Jan Kowalski', lineCount: 1, netCents: 1400 },
    { id: 'inv-2', number: 'FV/2026/002', issueDate: '2026-03-10', customerName: 'Jan Kowalski', lineCount: 1, netCents: 10000 },
    { id: 'inv-3', number: 'FV/2026/003', issueDate: '2026-03-10', customerName: 'Hurtownia Łódź sp. z o.o.', lineCount: 1, netCents: 999 },
    { id: 'inv-1', number: 'FV/2026/001', issueDate: '2026-03-02', customerName: 'Hurtownia Łódź sp. z o.o.', lineCount: 2, netCents: 3250 },
    { id: 'inv-4', number: 'FV/2026/004', issueDate: '2026-02-27', customerName: 'Hurtownia Łódź sp. z o.o.', lineCount: 3, netCents: 108 },
    { id: 'inv-6', number: 'FV/2025/112', issueDate: '2025-12-31', customerName: 'Hurtownia Łódź sp. z o.o.', lineCount: 1, netCents: 49200 },
  ]);
});

test("another tenant's overview holds only its own invoices", async () => {
  const getInvoiceOverview = loadOverview();
  const rows = await getInvoiceOverview(createDb(data), 't-globex');
  assert.deepStrictEqual(pick(rows), [
    { id: 'g-1', number: 'FV/2026/001', issueDate: '2026-04-01', customerName: 'Globex Polska S.A.', lineCount: 1, netCents: 899991 },
  ]);
});

test('a tenant without invoices gets an empty list', async () => {
  const getInvoiceOverview = loadOverview();
  assert.deepStrictEqual(await getInvoiceOverview(createDb(data), 't-nobody'), []);
});
