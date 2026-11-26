'use strict';
// How the old service was started (being retired): the hand-rolled router with the invoices module on it.
const { createRouter } = require('./router.js');
const invoices = require('./invoices.js');

function createLegacyServer({ apiKeys, clock = { now: () => Date.now() } }) {
  const router = createRouter({ apiKeys });
  invoices.register(router, { clock });
  return router.server();
}

module.exports = { createLegacyServer };
