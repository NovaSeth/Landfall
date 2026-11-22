'use strict';

const isWordChar = (ch) => ch !== undefined && (ch === '/' || /[\p{L}\p{N}]/u.test(ch));

// Position of the first whole-token mention of the number in the title, or -1.
function mentionAt(title, number) {
  const text = title.toLowerCase();
  const needle = number.toLowerCase();
  let at = text.indexOf(needle);
  while (at !== -1) {
    if (!isWordChar(text[at - 1]) && !isWordChar(text[at + needle.length])) return at;
    at = text.indexOf(needle, at + 1);
  }
  return -1;
}

// reconcile(invoices, transfers) -> { paid: [{ invoiceNumber, transferId }], unpaidInvoices: [number], unmatchedTransfers: [id] }
// See "Matching rule" in the README.
function reconcile(invoices, transfers) {
  const paidBy = new Map();
  const used = new Set();

  transfers.sort((a, b) => (a.date === b.date ? (a.id < b.id ? -1 : 1) : a.date < b.date ? -1 : 1));
  for (const transfer of transfers) {
    let best = null;
    let bestAt = Infinity;
    for (const invoice of invoices) {
      const at = mentionAt(transfer.title, invoice.number);
      if (at !== -1 && at < bestAt && transfer.amount === invoice.amount && !paidBy.has(invoice.number)) {
        best = invoice;
        bestAt = at;
      }
    }
    if (best) {
      paidBy.set(best.number, transfer.id);
      used.add(transfer.id);
    }
  }

  return {
    paid: invoices.filter((i) => paidBy.has(i.number)).map((i) => ({ invoiceNumber: i.number, transferId: paidBy.get(i.number) })),
    unpaidInvoices: invoices.filter((i) => !paidBy.has(i.number)).map((i) => i.number),
    unmatchedTransfers: transfers.filter((t) => !used.has(t.id)).map((t) => t.id),
  };
}

module.exports = { reconcile };
