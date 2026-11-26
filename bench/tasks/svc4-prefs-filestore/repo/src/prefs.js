'use strict';
// Preference documents on the new router and file store. This replaces src/legacy/prefs.js; docs/spec.md describes
// the behaviour the apps rely on.
//
// registerPrefs(router, deps) adds the routes to a router from src/router.js.
//   deps.files   createFileStore({ root }) from src/file-store.js
//   deps.clock   { now() }
//   deps.logger  { info, warn, error }
function registerPrefs(router, { files, clock, logger }) {
  // TODO: port the routes of src/legacy/prefs.js.
}

module.exports = { registerPrefs };
