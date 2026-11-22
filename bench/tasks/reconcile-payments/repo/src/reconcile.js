'use strict';

// reconcile(invoices, transfers) -> { paid: [{ invoiceNumber, transferId }], unpaidInvoices: [number], unmatchedTransfers: [id] }
// See "Matching rule" in the README.
function reconcile(invoices, transfers) {
  throw new Error('reconcile is not implemented yet');
}

module.exports = { reconcile };
