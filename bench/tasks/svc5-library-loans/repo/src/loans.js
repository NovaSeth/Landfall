'use strict';

// The loans module on the new stack: routes registered on the app (src/app.js, docs/app.md) over the asynchronous
// document store (src/store.js, docs/store.md). Behaviour: docs/spec.md. The old implementation is src/legacy/loans.js.
//
// registerLoans(app, { store, clock, logger })
function registerLoans(app, { store, clock, logger }) {
  // TODO: port src/legacy/loans.js
}

module.exports = { registerLoans };
