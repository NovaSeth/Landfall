'use strict';
// The invoices module on the app kit (src/kit.js) and the document store (src/db.js).
// It replaces legacy/invoices.js; docs/spec.md is the contract clients rely on.

// Registers the invoice routes on the app. deps: { db, apiKeys, clock, logger }.
// eslint-disable-next-line no-unused-vars
function registerInvoices(app, deps) {
  // TODO: port legacy/invoices.js
}

module.exports = { registerInvoices };
