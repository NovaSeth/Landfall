'use strict';
// TV pairing (RFC 8628 device authorization grant) on the new router and store. This replaces
// src/legacy/pairing.js; docs/spec.md describes the behaviour the TV apps and the pairing page rely on.
//
// registerPairing(router, deps) adds the routes to a router from src/router.js.
//   deps.store   createStore() from src/store.js
//   deps.clock   { now() }
//   deps.logger  { info, warn, error }
//   deps.config  { verificationUri, clients: [{ client_id, name }] }
function registerPairing(router, { store, clock, logger, config }) {
  // TODO: port the routes of src/legacy/pairing.js.
}

module.exports = { registerPairing };
