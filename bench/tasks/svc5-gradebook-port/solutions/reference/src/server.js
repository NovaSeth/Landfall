'use strict';
const { createApp } = require('./app.js');
const { registerGradebook } = require('./gradebook.js');

const silentLogger = { info() {}, warn() {}, error() {} };

// createServer(deps) returns an http.Server; the caller decides when to listen.
// deps: { store, auth, clock, logger } - see README.md.
function createServer({ store, auth, clock = { now: () => Date.now() }, logger = silentLogger }) {
  const app = createApp({ logger });

  app.route('GET', '/health', async () => ({ status: 200, body: { ok: true } }));

  registerGradebook(app, { store, auth, clock, logger });

  return app.server();
}

module.exports = { createServer };
