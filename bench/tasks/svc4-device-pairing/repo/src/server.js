'use strict';
const http = require('node:http');
const { createRouter } = require('./router.js');
const { registerPairing } = require('./pairing.js');

const silentLogger = { info() {}, warn() {}, error() {} };

// createServer(deps) returns an http.Server; the caller decides when to listen.
//   store   createStore() from src/store.js
//   users   createUsers() from src/users.js (session tokens of the pairing page)
//   clock   { now() } in milliseconds since the epoch
//   logger  { info, warn, error }, optional
//   config  { verificationUri, clients: [{ client_id, name }] }
function createServer({ store, users, clock = { now: () => Date.now() }, logger = silentLogger, config }) {
  const router = createRouter({ authenticate: (token) => users.byToken(token), logger });
  router.get('/health', async () => ({ status: 200, body: { ok: true } }));
  registerPairing(router, { store, clock, logger, config });
  return http.createServer((req, res) => router.handle(req, res));
}

module.exports = { createServer };
