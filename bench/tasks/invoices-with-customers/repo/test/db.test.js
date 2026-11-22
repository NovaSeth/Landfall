'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createDb } = require('../src/db.js');

const data = {
  invoices: [
    { id: 'inv-1', tenantId: 't-acme', number: 'FV/2026/001', customerId: 'c-1', issueDate: '2026-03-02' },
    { id: 'inv-2', tenantId: 't-globex', number: 'FV/2026/001', customerId: 'c-9', issueDate: '2026-03-04' },
  ],
  customers: [
    { id: 'c-1', tenantId: 't-acme', name: 'Hurtownia Łódź sp. z o.o.' },
    { id: 'c-9', tenantId: 't-globex', name: 'Jan Kowalski' },
  ],
  lines: [
    { id: 'l-1', invoiceId: 'inv-1', description: 'Konsultacje', quantity: 2, unitPriceCents: 15000 },
    { id: 'l-2', invoiceId: 'inv-2', description: 'Hosting', quantity: 1, unitPriceCents: 4900 },
  ],
};

test('lists invoices of one tenant only', async () => {
  const db = createDb(data);
  const invoices = await db.invoices.listByTenant('t-acme');
  assert.deepStrictEqual(invoices.map((i) => i.id), ['inv-1']);
});

test('customers by id, one or many; unknown ids give null or are skipped', async () => {
  const db = createDb(data);
  assert.strictEqual((await db.customers.getById('c-1')).name, 'Hurtownia Łódź sp. z o.o.');
  assert.strictEqual(await db.customers.getById('c-404'), null);
  const many = await db.customers.getByIds(['c-9', 'c-404', 'c-1']);
  assert.deepStrictEqual(many.map((c) => c.id).sort(), ['c-1', 'c-9']);
});

test('lines by invoice id, one or many', async () => {
  const db = createDb(data);
  assert.deepStrictEqual((await db.lines.listByInvoiceId('inv-1')).map((l) => l.id), ['l-1']);
  assert.deepStrictEqual((await db.lines.listByInvoiceIds(['inv-1', 'inv-2'])).map((l) => l.id).sort(), ['l-1', 'l-2']);
});

test('every call is counted and returns copies', async () => {
  const db = createDb(data);
  const [first] = await db.invoices.listByTenant('t-acme');
  first.number = 'changed';
  assert.strictEqual((await db.invoices.listByTenant('t-acme'))[0].number, 'FV/2026/001');
  await db.customers.getByIds([]);
  assert.strictEqual(db.stats.calls, 3);
});
