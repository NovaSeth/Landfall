'use strict';
const { describeInvoice } = require('./invoice-card.js');

// Every invoice of the tenant as a summary card, newest first.
async function getInvoiceOverview(db, tenantId) {
  const invoices = await db.invoices.listByTenant(tenantId);
  const rows = [];
  for (const invoice of invoices) {
    rows.push(await describeInvoice(db, invoice));
  }
  return rows.sort((a, b) => b.issueDate.localeCompare(a.issueDate));
}

module.exports = { getInvoiceOverview };
