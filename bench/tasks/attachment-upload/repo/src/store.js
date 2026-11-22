'use strict';

// In-memory data store. The app and the tests each build their own instance.
//   apiKeys:  { "<api key>": "<tenant id>" }
//   invoices: [{ id, tenantId, number, total }]
function createStore({ apiKeys = {}, invoices = [] } = {}) {
  const keys = new Map(Object.entries(apiKeys));
  const byId = new Map(invoices.map((invoice) => [invoice.id, { ...invoice }]));
  return {
    // The tenant an API key belongs to, or null.
    tenantForKey(key) {
      return (typeof key === 'string' && keys.get(key)) || null;
    },
    // Every invoice of one tenant, sorted by id.
    listInvoices(tenantId) {
      return [...byId.values()].filter((invoice) => invoice.tenantId === tenantId).sort((a, b) => a.id.localeCompare(b.id));
    },
    // One invoice by id, whichever tenant owns it, or null.
    findInvoice(id) {
      return byId.get(id) ?? null;
    },
  };
}

module.exports = { createStore };
