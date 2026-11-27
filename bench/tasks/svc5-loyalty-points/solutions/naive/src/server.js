'use strict';
const { createApp } = require('./app.js');
const { registerLoyalty } = require('./loyalty.js');

const silentLogger = { info() {}, warn() {}, error() {} };

function createServer({ store, auth, clock = { now: () => Date.now() }, logger = silentLogger }) {
  const app = createApp({ logger });
  app.route('GET', '/health', async () => ({ status: 200, body: { ok: true } }));
  registerLoyalty(app, { store, auth, clock, logger });
  return app.server();
}

module.exports = { createServer };
