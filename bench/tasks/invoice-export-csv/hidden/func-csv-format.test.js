'use strict';
// Protects the agreed export format: text/csv, the header row and column order, the stored values in each column,
// amounts in zloty with exactly two decimals and a dot (credit notes negative), and the existing list endpoint.
const test = require('node:test');
const assert = require('node:assert');
const { withApi, exportRows, money } = require('./_api.js');

const invoices = [
  { tenantId: 'tenant-a', number: 'FV/2026/03/001', customer: 'Jan Kowalski', issueDate: '2026-03-02', net: 123450, vat: 28394, gross: 151844 },
  { tenantId: 'tenant-a', number: 'FV/2026/03/002', customer: 'Zakład Usługowy Łączność', issueDate: '2026-03-15', net: 5, vat: 0, gross: 5 },
  { tenantId: 'tenant-a', number: 'FV/2026/03/003', customer: 'Gęślą Jaźń S.A.', issueDate: '2026-03-31', net: 100000000, vat: 23000000, gross: 123000000 },
  { tenantId: 'tenant-a', number: 'KOR/2026/03/001', customer: 'Jan Kowalski', issueDate: '2026-04-01', net: -10000, vat: -2300, gross: -12300 },
  { tenantId: 'tenant-a', number: 'FV/2026/04/001', customer: 'Anna Nowak', issueDate: '2026-04-02', net: 1999, vat: 460, gross: 2459 },
];

test('exports the invoices as CSV with the agreed header, column order and amount format', async () => {
  await withApi(invoices, async ({ get, keyA, as }) => {
    const { byNumber } = await exportRows(get, as(keyA), assert);
    for (const invoice of invoices) {
      const row = byNumber(invoice.number);
      assert.ok(row, `the export has a row for ${invoice.number}`);
      assert.deepStrictEqual(row, [invoice.number, invoice.customer, invoice.issueDate, money(invoice.net), money(invoice.vat), money(invoice.gross)]);
    }
  });
});

test('spot values of the amount format', () => {
  // Guards the helper above against drift; these are the literal values the prompt's rule implies.
  assert.deepStrictEqual([123450, 5, 0, -2300, 100000000].map(money), ['1234.50', '0.05', '0.00', '-23.00', '1000000.00']);
});

test('the existing list endpoint keeps working', async () => {
  await withApi(invoices, async ({ get, keyA, as }) => {
    const res = await get('/invoices', as(keyA));
    assert.strictEqual(res.status, 200);
    assert.strictEqual(JSON.parse(res.body).invoices.length, invoices.length);
  });
});
