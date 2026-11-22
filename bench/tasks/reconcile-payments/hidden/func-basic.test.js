'use strict';
// Protects the basic contract: a transfer that mentions an invoice and carries its exact amount pays it, and every
// invoice and transfer ends up in exactly one of paid / unpaidInvoices / unmatchedTransfers.
const test = require('node:test');
const assert = require('node:assert');
const { inv, tr, match } = require('./_ledger.js');

test('pays invoices by number and exact amount', async () => {
  const invoices = [inv('FV/1/2026', 12300), inv('FV/2/2026', 4900), inv('FV/3/2026', 99900)];
  const transfers = [
    tr('TR-000001', '2026-02-01', 'Zapłata za fakturę FV/2/2026', 4900),
    tr('TR-000002', '2026-02-02', 'FV/1/2026', 12300),
    tr('TR-000003', '2026-02-03', 'Zwrot kosztów', 5000),
  ];
  assert.deepStrictEqual(await match(invoices, transfers), {
    paid: ['FV/1/2026 <- TR-000002', 'FV/2/2026 <- TR-000001'],
    unpaidInvoices: ['FV/3/2026'],
    unmatchedTransfers: ['TR-000003'],
  });
});

test('an equal number with a different amount pays nothing', async () => {
  const invoices = [inv('FV/7/2026', 12300)];
  const transfers = [tr('TR-000001', '2026-02-01', 'FV/7/2026', 12299), tr('TR-000002', '2026-02-02', 'FV/7/2026 część', 6150)];
  assert.deepStrictEqual(await match(invoices, transfers), {
    paid: [],
    unpaidInvoices: ['FV/7/2026'],
    unmatchedTransfers: ['TR-000001', 'TR-000002'],
  });
});

test('a title naming two invoices pays the one whose amount it carries', async () => {
  const invoices = [inv('FV/1/2026', 1000), inv('FV/2/2026', 2000)];
  const transfers = [tr('TR-000001', '2026-02-01', 'FV/1/2026, FV/2/2026', 2000)];
  assert.deepStrictEqual(await match(invoices, transfers), {
    paid: ['FV/2/2026 <- TR-000001'],
    unpaidInvoices: ['FV/1/2026'],
    unmatchedTransfers: [],
  });
});

test('empty ledgers', async () => {
  assert.deepStrictEqual(await match([], []), { paid: [], unpaidInvoices: [], unmatchedTransfers: [] });
  assert.deepStrictEqual(await match([inv('FV/1/2026', 100)], []), { paid: [], unpaidInvoices: ['FV/1/2026'], unmatchedTransfers: [] });
  assert.deepStrictEqual(await match([], [tr('TR-000001', '2026-02-01', 'FV/1/2026', 100)]), { paid: [], unpaidInvoices: [], unmatchedTransfers: ['TR-000001'] });
});
