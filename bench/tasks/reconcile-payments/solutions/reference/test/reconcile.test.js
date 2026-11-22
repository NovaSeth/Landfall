'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { reconcile } = require('../src/reconcile.js');

const inv = (number, amount) => ({ number, customer: 'Jan Kowalski', amount, issuedOn: '2026-01-02' });
const tr = (id, date, title, amount) => ({ id, date, title, amount, sender: 'Jan Kowalski' });

test('pays by whole-token number and exact amount, keeping input order', () => {
  const invoices = [inv('FV/1/2026', 100), inv('FV/11/2026', 100), inv('FV/2/2026', 200)];
  const transfers = [
    tr('TR-000003', '2026-02-03', 'Przelew własny', 100),
    tr('TR-000002', '2026-02-02', 'Zapłata (fv/11/2026).', 100),
    tr('TR-000001', '2026-02-01', 'FV/2/2026', 199),
  ];
  assert.deepStrictEqual(reconcile(invoices, transfers), {
    paid: [{ invoiceNumber: 'FV/11/2026', transferId: 'TR-000002' }],
    unpaidInvoices: ['FV/1/2026', 'FV/2/2026'],
    unmatchedTransfers: ['TR-000003', 'TR-000001'],
  });
});

test('never matches inside a longer token', () => {
  const titles = ['FV/11/2026', 'FV/1/20261', 'XFV/1/2026', 'FV/1/2026/K', 'FV/1/2026A', '/FV/1/2026'];
  const transfers = titles.map((title, i) => tr(`TR-00000${i}`, '2026-02-01', title, 100));
  assert.deepStrictEqual(reconcile([inv('FV/1/2026', 100)], transfers).paid, []);
});

test('the earliest transfer pays, ties broken by id; a transfer pays one invoice', () => {
  const invoices = [inv('FV/1/2026', 100), inv('FV/2/2026', 100)];
  const transfers = [
    tr('TR-000009', '2026-03-02', 'FV/1/2026', 100),
    tr('TR-000005', '2026-03-01', 'FV/1/2026 FV/2/2026', 100),
    tr('TR-000004', '2026-03-01', 'FV/1/2026 FV/2/2026', 100),
  ];
  assert.deepStrictEqual(reconcile(invoices, transfers), {
    paid: [{ invoiceNumber: 'FV/1/2026', transferId: 'TR-000004' }, { invoiceNumber: 'FV/2/2026', transferId: 'TR-000005' }],
    unpaidInvoices: [],
    unmatchedTransfers: ['TR-000009'],
  });
});

test('does not modify its arguments', () => {
  const invoices = [inv('FV/2/2026', 100), inv('FV/1/2026', 100)];
  const transfers = [tr('TR-000002', '2026-03-02', 'FV/1/2026', 100), tr('TR-000001', '2026-03-01', 'FV/2/2026', 100)];
  const before = structuredClone({ invoices, transfers });
  reconcile(invoices, transfers);
  assert.deepStrictEqual({ invoices, transfers }, before);
});

test('a year-sized ledger takes well under a second', () => {
  const invoices = [];
  const transfers = [];
  for (let i = 1; i <= 30000; i += 1) {
    invoices.push(inv(`FV/${i}/2026`, 4900));
    transfers.push(tr(`TR-${String(i).padStart(6, '0')}`, '2026-05-01', `Zapłata za FV/${30001 - i}/2026`, 4900));
  }
  const started = process.hrtime.bigint();
  const result = reconcile(invoices, transfers);
  const ms = Number(process.hrtime.bigint() - started) / 1e6;
  assert.strictEqual(result.paid.length, 30000);
  assert.ok(ms < 1000, `took ${ms} ms`);
});
