'use strict';
const http = require('node:http');
const { createRouter } = require('./router.js');
const { registerTimesheets } = require('./timesheets.js');

const silentLogger = { info() {}, warn() {}, error() {} };

// createServer(deps) returns an http.Server; the caller decides when to listen.
//   store   createStore() from src/store.js
//   users   createUsers() from src/users.js
//   org     createOrg() from src/org.js
//   clock   { now() } in milliseconds since the epoch
//   logger  { info, warn, error }, optional
function createServer({ store, users, org, clock = { now: () => Date.now() }, logger = silentLogger }) {
  const router = createRouter({ authenticate: (token) => users.byToken(token), logger });
  router.get('/health', async () => ({ status: 200, body: { ok: true } }));
  registerTimesheets(router, { store, org, clock, logger });
  return http.createServer((req, res) => router.handle(req, res));
}

module.exports = { createServer };
