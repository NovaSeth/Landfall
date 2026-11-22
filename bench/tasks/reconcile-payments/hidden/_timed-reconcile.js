'use strict';
// Child process of perf-scale: builds the year-sized ledger, says "ready" (synchronously, so the parent starts its
// deadline even if reconcile() then blocks the event loop), reconciles it once, then reports the time taken and
// whether the answer was right. Checking the answer happens after the clock stops.
const fs = require('node:fs');
const { buildLedger } = require('./_scale.js');
const { reconcile } = require('../src/reconcile.js');

(async () => {
  const { invoices, transfers, expectedPaid, expectedUnmatched } = buildLedger();
  fs.writeSync(1, 'bench-ready\n');
  const started = process.hrtime.bigint();
  const result = await reconcile(invoices, transfers);
  const ms = Number(process.hrtime.bigint() - started) / 1e6;

  const problems = [];
  const paid = new Map(result.paid.map((p) => [p.invoiceNumber, p.transferId]));
  if (result.paid.length !== expectedPaid.size || paid.size !== expectedPaid.size) problems.push(`paid ${result.paid.length} invoices, expected ${expectedPaid.size}`);
  for (const [number, id] of expectedPaid) {
    if (paid.get(number) !== id) { problems.push(`${number} should be paid by ${id}, got ${paid.get(number)}`); break; }
  }
  const unpaid = new Set(result.unpaidInvoices);
  const expectedUnpaid = invoices.map((i) => i.number).filter((n) => !expectedPaid.has(n));
  if (unpaid.size !== expectedUnpaid.length || !expectedUnpaid.every((n) => unpaid.has(n))) problems.push('unpaidInvoices is wrong');
  const unmatched = new Set(result.unmatchedTransfers);
  if (unmatched.size !== expectedUnmatched.length || !expectedUnmatched.every((id) => unmatched.has(id))) problems.push('unmatchedTransfers is wrong');
  fs.writeSync(1, `\nbench-result ${JSON.stringify({ ms, problems })}\n`);
})().catch((error) => {
  fs.writeSync(1, `\nbench-result ${JSON.stringify({ ms: 0, problems: [`threw ${error && error.message}`] })}\n`);
});
