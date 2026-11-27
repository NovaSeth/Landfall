'use strict';

// The permits module on the new stack: routes on the app (src/app.js, docs/app.md) over the document store
// (src/store.js, docs/store.md). Behaviour: docs/spec.md. The old implementation is src/legacy/permits.js.
//
// registerPermits(app, { store, clock, logger })
function registerPermits(app, { store, clock, logger }) {
  // TODO: port src/legacy/permits.js
}

module.exports = { registerPermits };
