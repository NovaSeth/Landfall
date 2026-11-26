'use strict';
// How the old service was started (being retired): one store shared by two listeners. The checkout listener is
// public; the back-office listener was bound to the office network only.
const { createRouter } = require('./router.js');
const { createMemStore } = require('./memstore.js');
const coupons = require('./coupons.js');

function createLegacyServers({ apiKeys, clock = { now: () => Date.now() } }) {
  const store = createMemStore();
  const checkout = createRouter({ apiKeys });
  const backOffice = createRouter({ apiKeys });
  coupons.registerCheckout(checkout, { store, clock });
  coupons.registerBackOffice(backOffice, { store, clock });
  return { checkout: checkout.server(), backOffice: backOffice.server() };
}

module.exports = { createLegacyServers };
