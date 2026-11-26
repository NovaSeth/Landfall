'use strict';
const { createApp } = require('./kit.js');
const { registerAttachments } = require('./attachments.js');

const silentLogger = { info() {}, warn() {}, error() {} };

// createServer(deps) returns an http.Server; the caller decides when to listen.
//   db       createDb() from src/db.js: attachment metadata lives there
//   blobs    createBlobStore() from src/blobs.js: file contents live there
//   auth     { lookup(token) } -> { user, role } or null; role is 'agent' or 'customer'
//   tickets  { canAccess(user, ticketId) } -> Promise<boolean>; user is the user id string from auth.lookup
//   clock    { now() } in milliseconds since the epoch; every time comes from it
//   logger   { info, warn, error }(message, fields); optional
function createServer({ db, blobs, auth, tickets, clock = { now: () => Date.now() }, logger = silentLogger }) {
  const app = createApp({ logger });
  app.route('GET', '/health', async () => ({ status: 200, json: { ok: true } }));
  registerAttachments(app, { db, blobs, auth, tickets, clock, logger });
  return app.server();
}

module.exports = { createServer };
