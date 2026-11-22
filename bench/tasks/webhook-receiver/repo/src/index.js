'use strict';
// Production entry point: configuration from the real environment, a store seeded with demo invoices.
const { loadConfig } = require('./config.js');
const { createStore } = require('./store.js');
const { createServer } = require('./server.js');

const config = loadConfig(process.env);
const store = createStore([
  { id: 'INV-2026-0001', customer: 'Kowalski i Wspólnicy sp.j.', amount: 12300, currency: 'PLN', status: 'open', paidAmount: 0 },
  { id: 'INV-2026-0002', customer: 'Piekarnia Nowak', amount: 9900, currency: 'PLN', status: 'open', paidAmount: 0 },
]);

createServer({ store, config }).listen(config.port, config.host, () => {
  console.log(`invoicing-api listening on http://${config.host}:${config.port}`);
});
