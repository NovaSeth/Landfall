'use strict';

// createStore(invoices) - in-memory invoice store with the same async interface as the database adapter.
// It always hands out copies, so a caller changes an invoice only by saving it back.
function createStore(invoices = []) {
  const rows = new Map(invoices.map((invoice) => [invoice.id, structuredClone(invoice)]));
  return {
    async getInvoice(id) {
      const row = rows.get(id);
      return row ? structuredClone(row) : null;
    },
    async saveInvoice(invoice) {
      rows.set(invoice.id, structuredClone(invoice));
      return structuredClone(invoice);
    },
  };
}

module.exports = { createStore };
