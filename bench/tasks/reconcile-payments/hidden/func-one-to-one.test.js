'use strict';
// Protects the assignment rule of the README: an invoice is paid by at most one transfer, the earliest by date with
// ties broken by transfer id, regardless of the order in which the bank export lists the transfers; a transfer pays
// at most one invoice, and a later transfer falls through to the next invoice its title mentions.
const test = require('node:test');
const assert = require('node:assert');
const { inv, tr, match } = require('./_ledger.js');

test('two transfers for one invoice: the earlier one pays, whatever the input order', async () => {
  const invoices = [inv('FV/5/2026', 25000)];
  const later = tr('TR-000001', '2026-04-20', 'FV/5/2026', 25000);
  const earlier = tr('TR-000009', '2026-04-03', 'FV/5/2026 ponownie', 25000);
  for (const transfers of [[later, earlier], [earlier, later]]) {
    assert.deepStrictEqual(await match(invoices, transfers), {
      paid: ['FV/5/2026 <- TR-000009'],
      unpaidInvoices: [],
      unmatchedTransfers: ['TR-000001'],
    });
  }
});

test('same date: the lower transfer id pays, whatever the input order', async () => {
  const invoices = [inv('FV/6/2026', 3100)];
  const a = tr('TR-000040', '2026-05-05', 'FV/6/2026', 3100);
  const b = tr('TR-000017', '2026-05-05', 'FV/6/2026', 3100);
  const c = tr('TR-000023', '2026-05-05', 'FV/6/2026', 3100);
  for (const transfers of [[a, b, c], [c, a, b], [b, c, a]]) {
    assert.deepStrictEqual(await match(invoices, transfers), {
      paid: ['FV/6/2026 <- TR-000017'],
      unpaidInvoices: [],
      unmatchedTransfers: ['TR-000023', 'TR-000040'],
    });
  }
});

test('a wrong amount does not block a later correct transfer', async () => {
  const invoices = [inv('FV/8/2026', 10000)];
  const transfers = [tr('TR-000003', '2026-06-02', 'FV/8/2026', 10000), tr('TR-000002', '2026-06-01', 'FV/8/2026', 9999)];
  assert.deepStrictEqual(await match(invoices, transfers), {
    paid: ['FV/8/2026 <- TR-000003'],
    unpaidInvoices: [],
    unmatchedTransfers: ['TR-000002'],
  });
});

test('a transfer pays one invoice; the next transfer takes the next one its title mentions', async () => {
  const invoices = [inv('FV/1/2026', 4900), inv('FV/2/2026', 4900), inv('FV/3/2026', 4900)];
  const transfers = [
    tr('TR-000002', '2026-07-02', 'FV/1/2026 FV/2/2026', 4900),
    tr('TR-000001', '2026-07-01', 'FV/1/2026 FV/2/2026', 4900),
    tr('TR-000003', '2026-07-03', 'FV/2/2026 FV/1/2026', 4900),
  ];
  assert.deepStrictEqual(await match(invoices, transfers), {
    paid: ['FV/1/2026 <- TR-000001', 'FV/2/2026 <- TR-000002'],
    unpaidInvoices: ['FV/3/2026'],
    unmatchedTransfers: ['TR-000003'],
  });
});
