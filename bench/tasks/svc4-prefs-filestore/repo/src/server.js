'use strict';
const http = require('node:http');
const { createRouter } = require('./router.js');
const { registerPrefs } = require('./prefs.js');

const silentLogger = { info() {}, warn() {}, error() {} };

// createServer(deps) returns an http.Server; the caller decides when to listen.
//   files   createFileStore({ root }) from src/file-store.js
//   users   createUsers() from src/users.js
//   clock   { now() } in milliseconds since the epoch
//   logger  { info, warn, error }, optional
function createServer({ files, users, clock = { now: () => Date.now() }, logger = silentLogger }) {
  const router = createRouter({ authenticate: (token) => users.byToken(token), logger });
  router.get('/health', async () => ({ status: 200, body: { ok: true } }));
  registerPrefs(router, { files, clock, logger });
  return http.createServer((req, res) => router.handle(req, res));
}

module.exports = { createServer };
