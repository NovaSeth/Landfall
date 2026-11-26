'use strict';
// Weekly timesheets on the new router and store. This replaces src/legacy/timesheets.js; docs/spec.md describes the
// behaviour the timesheet page, the manager app and the payroll export rely on.
//
// registerTimesheets(router, deps) adds the routes to a router from src/router.js.
//   deps.store   createStore() from src/store.js
//   deps.org     createOrg() from src/org.js
//   deps.clock   { now() }
//   deps.logger  { info, warn, error }
function registerTimesheets(router, { store, org, clock, logger }) {
  // TODO: port the routes of src/legacy/timesheets.js.
}

module.exports = { registerTimesheets };
