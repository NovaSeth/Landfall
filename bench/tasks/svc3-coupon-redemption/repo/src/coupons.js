'use strict';
// The coupons module on the app kit (src/kit.js) and the document store (src/db.js).
// It replaces legacy/coupons.js; docs/spec.md is the contract the storefront and the back office rely on.

// Registers the coupon routes on the app. deps: { db, apiKeys, clock, logger }.
// eslint-disable-next-line no-unused-vars
function registerCoupons(app, deps) {
  // TODO: port legacy/coupons.js
}

module.exports = { registerCoupons };
