'use strict';

const INVOICE_NUMBER = /^FV\/\d+\/\d{4}$/;

// True when the text is a well-formed invoice number such as "FV/123/2026".
function isInvoiceNumber(text) {
  return typeof text === 'string' && INVOICE_NUMBER.test(text);
}

// Total invoiced amount (in grosze) per customer, as a Map in first-seen customer order. One pass over the ledger.
function totalsByCustomer(invoices) {
  const totals = new Map();
  for (const invoice of invoices) {
    totals.set(invoice.customer, (totals.get(invoice.customer) ?? 0) + invoice.amount);
  }
  return totals;
}

module.exports = { isInvoiceNumber, totalsByCustomer };
