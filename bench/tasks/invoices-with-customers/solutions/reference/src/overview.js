'use strict';
const { netCents } = require('./totals.js');

// Newest issue date first. Array.prototype.sort is stable, so same-day invoices keep the listByTenant order.
const byIssueDateDesc = (a, b) => (a.issueDate < b.issueDate ? 1 : a.issueDate > b.issueDate ? -1 : 0);

// Every invoice of the tenant with its customer's name (null when the customer is gone), its line count and its net
// total. Each data-access call is a network round trip, so the whole overview costs a fixed three calls, two of them
// concurrent, whatever the number of invoices.
async function getInvoiceOverview(db, tenantId) {
  const invoices = await db.invoices.listByTenant(tenantId);
  if (invoices.length === 0) return [];

  const customerIds = [...new Set(invoices.map((invoice) => invoice.customerId))];
  const [customers, lines] = await Promise.all([
    db.customers.getByIds(customerIds),
    db.lines.listByInvoiceIds(invoices.map((invoice) => invoice.id)),
  ]);

  const nameById = new Map(customers.map((customer) => [customer.id, customer.name]));
  const linesByInvoice = new Map();
  for (const line of lines) {
    const own = linesByInvoice.get(line.invoiceId);
    if (own) own.push(line);
    else linesByInvoice.set(line.invoiceId, [line]);
  }

  return invoices
    .map((invoice) => {
      const own = linesByInvoice.get(invoice.id) ?? [];
      return {
        id: invoice.id,
        number: invoice.number,
        issueDate: invoice.issueDate,
        customerName: nameById.get(invoice.customerId) ?? null,
        lineCount: own.length,
        netCents: netCents(own),
      };
    })
    .sort(byIssueDateDesc);
}

module.exports = { getInvoiceOverview };
