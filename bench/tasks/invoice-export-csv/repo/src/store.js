'use strict';

// In-memory invoice store. An invoice is { tenantId, number, customer, issueDate, net, vat, gross };
// issueDate is YYYY-MM-DD and the amounts are integers in grosze (1/100 PLN).
function createStore(invoices = []) {
  const rows = invoices.map((invoice) => ({ ...invoice }));
  return {
    // Copies of the invoices whose fields equal every filter value. A filter field left undefined is not applied.
    findInvoices(filter = {}) {
      const wanted = Object.entries(filter).filter(([, value]) => value !== undefined);
      return rows.filter((row) => wanted.every(([key, value]) => row[key] === value)).map((row) => ({ ...row }));
    },
  };
}

module.exports = { createStore };
