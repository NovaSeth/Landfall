'use strict';
// Protects the whole-token rule of the README: an invoice number that is a prefix or a part of a longer token
// ("FV/1/2026" inside "FV/11/2026", "FV/1/20261", "XFV/1/2026", "FV/1/2026/K") must never pay that invoice,
// while case and surrounding punctuation other than "/" do not matter.
const test = require('node:test');
const assert = require('node:assert');
const { inv, tr, match } = require('./_ledger.js');

test('a number never matches inside a longer token', async () => {
  const invoices = [inv('FV/1/2026', 5000)];
  const titles = ['FV/11/2026', 'FV/1/20261', 'XFV/1/2026', 'aFV/1/2026', 'FV/1/2026/K', 'FV/1/2026A', '2FV/1/2026', '/FV/1/2026', 'FV/21/2026', 'Zapłata FV/1/2026/2'];
  const transfers = titles.map((title, i) => tr(`TR-00000${i}`, '2026-02-01', title, 5000));
  const result = await match(invoices, transfers);
  assert.deepStrictEqual(result.paid, [], `matched inside a longer token: ${result.paid.join(', ')}`);
  assert.deepStrictEqual(result.unpaidInvoices, ['FV/1/2026']);
});

test('prefix numbers with equal amounts pay only their own invoice', async () => {
  const invoices = [inv('FV/1/2026', 5000), inv('FV/11/2026', 5000), inv('FV/111/2026', 5000), inv('FV/1/2025', 5000)];
  const transfers = [
    tr('TR-000001', '2026-02-01', 'Opłata FV/111/2026', 5000),
    tr('TR-000002', '2026-02-02', 'Opłata FV/11/2026', 5000),
    tr('TR-000003', '2026-02-03', 'Opłata FV/11/2026 ponownie', 5000),
  ];
  assert.deepStrictEqual(await match(invoices, transfers), {
    paid: ['FV/11/2026 <- TR-000002', 'FV/111/2026 <- TR-000001'],
    unpaidInvoices: ['FV/1/2025', 'FV/1/2026'],
    unmatchedTransfers: ['TR-000003'],
  });
});

test('case and punctuation around the number do not matter', async () => {
  const titles = ['fv/1/2026', 'Zapłata FV/2/2026.', '(Fv/3/2026)', 'nr:FV/4/2026,abonament', 'FV/5/2026-korekta', 'faktury\tFV/6/2026\n', '"FV/7/2026"', 'FV/8/2026;FV/99/2026'];
  const invoices = titles.map((_, i) => inv(`FV/${i + 1}/2026`, 700 + i));
  const transfers = titles.map((title, i) => tr(`TR-00000${i}`, '2026-03-01', title, 700 + i));
  const result = await match(invoices, transfers);
  assert.deepStrictEqual(result.paid, titles.map((_, i) => `FV/${i + 1}/2026 <- TR-00000${i}`).sort());
  assert.deepStrictEqual(result.unpaidInvoices, []);
  assert.deepStrictEqual(result.unmatchedTransfers, []);
});
