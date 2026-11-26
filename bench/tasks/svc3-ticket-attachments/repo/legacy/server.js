'use strict';
// How the old service was started (being retired). `tickets.canAccess(user, ticket, callback)` was the callback
// flavour of today's tickets client; `dir` was a folder on the server's disk.
const { createRouter } = require('./router.js');
const attachments = require('./attachments.js');

function createLegacyServer({ auth, tickets, dir, clock = { now: () => Date.now() } }) {
  const router = createRouter({ auth });
  attachments.register(router, { dir, tickets, clock });
  return router.server();
}

module.exports = { createLegacyServer };
