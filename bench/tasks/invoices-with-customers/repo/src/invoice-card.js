'use strict';
const { netCents } = require('./totals.js');

// The summary card on an invoice's own page. customerName is null when the customer record no longer exists.
async function describeInvoice(db, invoice) {
  const [customer, lines] = await Promise.all([
    db.customers.getById(invoice.customerId),
    db.lines.listByInvoiceId(invoice.id),
  ]);
  return {
    id: invoice.id,
    number: invoice.number,
    issueDate: invoice.issueDate,
    customerName: customer ? customer.name : null,
    lineCount: lines.length,
    netCents: netCents(lines),
  };
}

module.exports = { describeInvoice };
