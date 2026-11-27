'use strict';

// The flags module on the new stack: routes on the app (src/app.js, docs/app.md) over the document store
// (src/store.js, docs/store.md). Behaviour: docs/spec.md. The old implementation is src/legacy/flags.js.
//
// registerFlags(app, { store, clock, logger })
function registerFlags(app, { store, clock, logger }) {
  // TODO: port src/legacy/flags.js
}

module.exports = { registerFlags };
