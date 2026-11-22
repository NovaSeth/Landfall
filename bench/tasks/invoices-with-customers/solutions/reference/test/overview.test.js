'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createDb } = require('../src/db.js');
const { getInvoiceOverview } = require('../src/overview.js');

const inv = (id, customerId, issueDate, tenantId = 't-acme') => ({ id, tenantId, number: `FV/${id}`, customerId, issueDate });
const line = (id, invoiceId, quantity, unitPriceCents) => ({ id, invoiceId, description: 'Usługa', quantity, unitPriceCents });

const data = {
  invoices: [
    inv('a', 'c-1', '2026-03-02'),
    inv('b', 'c-2', '2026-03-10'),
    inv('x', 'c-9', '2026-04-01', 't-globex'),
    inv('c', 'c-1', '2026-03-10'),
    inv('d', 'c-gone', '2026-01-15'),
  ],
  customers: [
    { id: 'c-1', tenantId: 't-acme', name: 'Hurtownia Łódź sp. z o.o.' },
    { id: 'c-2', tenantId: 't-acme', name: 'Jan Kowalski' },
    { id: 'c-9', tenantId: 't-globex', name: 'Globex Polska S.A.' },
  ],
  lines: [line('1', 'a', 2, 1500), line('2', 'a', 1, 250), line('3', 'b', 1, 10000), line('4', 'x', 5, 100), line('5', 'd', 3, 300)],
};

test('one row per invoice of the tenant, newest first, same day in listByTenant order', async () => {
  const rows = await getInvoiceOverview(createDb(data), 't-acme');
  assert.deepStrictEqual(rows, [
    { id: 'b', number: 'FV/b', issueDate: '2026-03-10', customerName: 'Jan Kowalski', lineCount: 1, netCents: 10000 },
    { id: 'c', number: 'FV/c', issueDate: '2026-03-10', customerName: 'Hurtownia Łódź sp. z o.o.', lineCount: 0, netCents: 0 },
    { id: 'a', number: 'FV/a', issueDate: '2026-03-02', customerName: 'Hurtownia Łódź sp. z o.o.', lineCount: 2, netCents: 3250 },
    { id: 'd', number: 'FV/d', issueDate: '2026-01-15', customerName: null, lineCount: 1, netCents: 900 },
  ]);
});

test('a tenant without invoices gets an empty list', async () => {
  assert.deepStrictEqual(await getInvoiceOverview(createDb(data), 't-nobody'), []);
});

test('the number of data-access calls does not grow with the number of invoices', async () => {
  const invoices = [];
  const lines = [];
  for (let i = 0; i < 300; i += 1) {
    invoices.push(inv(`i-${i}`, `c-${i % 7}`, `2026-01-${String(1 + (i % 28)).padStart(2, '0')}`));
    lines.push(line(`l-${i}`, `i-${i}`, 1, i));
  }
  const customers = Array.from({ length: 7 }, (_, i) => ({ id: `c-${i}`, tenantId: 't-acme', name: `Klient ${i}` }));
  const db = createDb({ invoices, customers, lines }, { latencyMs: 0 });
  const rows = await getInvoiceOverview(db, 't-acme');
  assert.strictEqual(rows.length, 300);
  assert.strictEqual(db.stats.calls, 3);
});
