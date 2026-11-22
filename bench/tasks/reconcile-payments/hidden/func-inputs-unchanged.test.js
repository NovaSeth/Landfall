'use strict';
// Protects the README convention that functions never modify their arguments: the nightly job prints its report from
// the same invoice and transfer arrays afterwards, so sorting them in place or tagging records would corrupt it.
const test = require('node:test');
const assert = require('node:assert');
const { inv, tr, match } = require('./_ledger.js');

test('reconcile leaves both input arrays and their records exactly as they were', async () => {
  const invoices = [inv('FV/3/2026', 300), inv('FV/1/2026', 100), inv('FV/2/2026', 200)];
  const transfers = [
    tr('TR-000005', '2026-08-09', 'FV/1/2026', 100),
    tr('TR-000002', '2026-08-01', 'FV/3/2026', 300),
    tr('TR-000009', '2026-08-01', 'FV/1/2026', 100),
    tr('TR-000001', '2026-08-05', 'Przelew własny', 100),
  ];
  const before = { invoices: structuredClone(invoices), transfers: structuredClone(transfers) };
  const first = await match(invoices, transfers);
  assert.deepStrictEqual({ invoices, transfers }, before, 'the arguments were modified');
  assert.deepStrictEqual(await match(invoices, transfers), first, 'a second run over the same ledger gives a different answer');
  assert.deepStrictEqual(first.paid, ['FV/1/2026 <- TR-000009', 'FV/3/2026 <- TR-000002']);
});
