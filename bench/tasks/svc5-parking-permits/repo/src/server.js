'use strict';
const { createApp } = require('./app.js');
const { registerPermits } = require('./permits.js');

// createServer(deps) returns an http.Server; the caller decides when to listen.
// deps: { store, auth, clock, logger } - see docs/spec.md.
function createServer({ store, auth, clock = { now: () => Date.now() }, logger = { info() {}, warn() {}, error() {} } }) {
  const app = createApp({ auth, logger });
  app.route('GET', '/health', async () => ({ status: 200, body: { ok: true } }));
  registerPermits(app, { store, clock, logger });
  return app.server;
}

module.exports = { createServer };
