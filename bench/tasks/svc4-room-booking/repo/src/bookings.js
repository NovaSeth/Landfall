'use strict';
// Room bookings on the new router and store. This replaces src/legacy/bookings.js; docs/spec.md describes the
// behaviour clients rely on.
//
// registerBookings(router, deps) adds the bookings routes to a router from src/router.js.
//   deps.store   createStore() from src/store.js
//   deps.rooms   [{ id, name }]
//   deps.clock   { now() }
//   deps.logger  { info, warn, error }
function registerBookings(router, { store, rooms, clock, logger }) {
  // TODO: port the routes of src/legacy/bookings.js.
}

module.exports = { registerBookings };
