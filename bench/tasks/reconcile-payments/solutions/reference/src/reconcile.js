'use strict';

// A token is a maximal run of letters, digits and "/": an invoice number is mentioned as a whole token exactly when
// one of the title's tokens equals it (ignoring case), because invoice numbers consist of those characters only.
const TOKEN = /[\p{L}\p{N}/]+/gu;

const chronological = (a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

// reconcile(invoices, transfers) -> { paid: [{ invoiceNumber, transferId }], unpaidInvoices: [number], unmatchedTransfers: [id] }
// See "Matching rule" in the README. Runs in O(invoices + transfers * title length): invoices are indexed by number,
// so a transfer looks up only the numbers its title mentions. The arguments are never modified.
function reconcile(invoices, transfers) {
  const byNumber = new Map();
  for (const invoice of invoices) byNumber.set(invoice.number.toLowerCase(), invoice);

  const paidBy = new Map(); // invoice -> transfer id
  const used = new Set(); // transfer ids that paid an invoice
  for (const transfer of [...transfers].sort(chronological)) {
    for (const [token] of String(transfer.title ?? '').matchAll(TOKEN)) {
      const invoice = byNumber.get(token.toLowerCase());
      if (invoice && !paidBy.has(invoice) && invoice.amount === transfer.amount) {
        paidBy.set(invoice, transfer.id);
        used.add(transfer.id);
        break;
      }
    }
  }

  const paid = [];
  const unpaidInvoices = [];
  for (const invoice of invoices) {
    if (paidBy.has(invoice)) paid.push({ invoiceNumber: invoice.number, transferId: paidBy.get(invoice) });
    else unpaidInvoices.push(invoice.number);
  }
  const unmatchedTransfers = transfers.filter((t) => !used.has(t.id)).map((t) => t.id);
  return { paid, unpaidInvoices, unmatchedTransfers };
}

module.exports = { reconcile };
