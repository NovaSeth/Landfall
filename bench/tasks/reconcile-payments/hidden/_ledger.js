'use strict';
// Shared by the hidden checks: builders for ledger records and a call to reconcile() whose result is read only through
// the fields the prompt names. Lists are compared as sets (sorted), so the order of the output is never graded.
const { reconcile } = require('../src/reconcile.js');

let seq = 0;
const inv = (number, amount) => ({ number, customer: `Klient ${(seq += 1)}`, amount, issuedOn: '2026-01-02' });
const tr = (id, date, title, amount) => ({ id, date, title, amount, sender: 'Jan Kowalski' });

async function match(invoices, transfers) {
  const result = await reconcile(invoices, transfers);
  return {
    paid: result.paid.map((p) => `${p.invoiceNumber} <- ${p.transferId}`).sort(),
    unpaidInvoices: [...result.unpaidInvoices].sort(),
    unmatchedTransfers: [...result.unmatchedTransfers].sort(),
  };
}

module.exports = { inv, tr, match, reconcile };
