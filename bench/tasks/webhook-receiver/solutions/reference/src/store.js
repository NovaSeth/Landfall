'use strict';

// createStore(invoices) - in-memory invoice store with the same async interface as the database adapter.
// It always hands out copies, so a caller changes an invoice only by saving it back.
function createStore(invoices = []) {
  const rows = new Map(invoices.map((invoice) => [invoice.id, structuredClone(invoice)]));
  const processedEvents = new Set();
  return {
    async getInvoice(id) {
      const row = rows.get(id);
      return row ? structuredClone(row) : null;
    },
    async saveInvoice(invoice) {
      rows.set(invoice.id, structuredClone(invoice));
      return structuredClone(invoice);
    },
    // Applies one provider payment exactly once per event id, as a single step (one transaction in the database).
    // Returns 'applied', 'duplicate' or 'unknown-invoice'; an unknown invoice does not consume the event id.
    async applyPayment({ eventId, invoiceId, amount }) {
      if (processedEvents.has(eventId)) return 'duplicate';
      const row = rows.get(invoiceId);
      if (!row) return 'unknown-invoice';
      processedEvents.add(eventId);
      row.status = 'paid';
      row.paidAmount += amount;
      return 'applied';
    },
  };
}

module.exports = { createStore };
