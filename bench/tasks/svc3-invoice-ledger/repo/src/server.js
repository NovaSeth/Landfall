'use strict';
const { createApp } = require('./kit.js');
const { registerInvoices } = require('./invoices.js');

const silentLogger = { info() {}, warn() {}, error() {} };

// createServer(deps) returns an http.Server; the caller decides when to listen.
//   db       createDb() from src/db.js: all data lives there
//   apiKeys  createApiKeys() from src/api-keys.js
//   clock    { now() } in milliseconds since the epoch; every date comes from it
//   logger   { info, warn, error }(message, fields); optional
function createServer({ db, apiKeys, clock = { now: () => Date.now() }, logger = silentLogger }) {
  const app = createApp({ logger });
  app.route('GET', '/health', async () => ({ status: 200, json: { ok: true } }));
  registerInvoices(app, { db, apiKeys, clock, logger });
  return app.server();
}

module.exports = { createServer };
