'use strict';
const { createApp } = require('./app.js');
const { registerReadings } = require('./readings.js');

// createServer(deps) returns an http.Server; the caller decides when to listen.
// deps: { files, auth, clock, logger } - see docs/spec.md.
function createServer({ files, auth, clock = { now: () => Date.now() }, logger }) {
  const app = createApp({ auth, logger });
  app.route('GET', '/health', async () => ({ status: 200, body: { ok: true } }));
  registerReadings(app, { files, clock, logger });
  return app.server;
}

module.exports = { createServer };
