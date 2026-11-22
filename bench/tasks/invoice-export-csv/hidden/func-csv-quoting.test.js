'use strict';
// Protects RFC 4180 output: customer names with commas, double quotes and line breaks must be quoted and escaped so a
// standard CSV parser reads every field back exactly and every record keeps its six columns.
const test = require('node:test');
const assert = require('node:assert');
const { withApi, exportRows } = require('./_api.js');

const customers = [
  'Kowalski, Nowak i Wspólnicy sp.j.',
  'Hurtownia "Pod Lipą"',
  '"Żabka" Polska, oddział 3',
  'ul. Długa 5\nlok. 2',
  'Biuro Rachunkowe\r\nMaria Wójcik',
  'Spółka ""Cudzysłów"", z o.o.',
  'Koniec przecinkiem,',
];
const invoices = customers.map((customer, i) => ({
  tenantId: 'tenant-a', number: `FV/2026/Q/${String(i + 1).padStart(3, '0')}`, customer, issueDate: '2026-05-10', net: 1000 + i, vat: 230, gross: 1230 + i,
}));

test('customer names with commas, quotes and line breaks round-trip through a standard CSV parser', async () => {
  await withApi(invoices, async ({ get, keyA, as }) => {
    const { byNumber } = await exportRows(get, as(keyA), assert);
    for (const invoice of invoices) {
      const row = byNumber(invoice.number);
      assert.ok(row, `the export has a row for ${invoice.number}`);
      assert.strictEqual(row[1], invoice.customer);
      assert.strictEqual(row[2], invoice.issueDate);
    }
  });
});
