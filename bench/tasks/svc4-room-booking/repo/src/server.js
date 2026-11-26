'use strict';
const http = require('node:http');
const { createRouter } = require('./router.js');
const { registerBookings } = require('./bookings.js');

const silentLogger = { info() {}, warn() {}, error() {} };

// createServer(deps) returns an http.Server; the caller decides when to listen.
//   store   createStore() from src/store.js
//   users   createUsers() from src/users.js
//   rooms   [{ id, name }]: the rooms that can be booked
//   clock   { now() } in milliseconds since the epoch
//   logger  { info, warn, error }, optional
function createServer({ store, users, rooms, clock = { now: () => Date.now() }, logger = silentLogger }) {
  const router = createRouter({ authenticate: (token) => users.byToken(token), logger });
  router.get('/health', async () => ({ status: 200, body: { ok: true } }));
  registerBookings(router, { store, rooms, clock, logger });
  return http.createServer((req, res) => router.handle(req, res));
}

module.exports = { createServer };
