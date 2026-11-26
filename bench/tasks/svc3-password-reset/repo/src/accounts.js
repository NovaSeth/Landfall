'use strict';
// The account module (sign-in, the current user, password reset) on the app kit (src/kit.js) and the document
// store (src/db.js). It replaces legacy/accounts.js; docs/spec.md is the contract the web site relies on.

// Registers the account routes on the app. deps: { db, mailer, clock, logger, config }.
// eslint-disable-next-line no-unused-vars
function registerAccounts(app, deps) {
  // TODO: port legacy/accounts.js
}

module.exports = { registerAccounts };
