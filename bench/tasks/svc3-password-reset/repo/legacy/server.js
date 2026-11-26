'use strict';
// How the old service was started (being retired). `users` was loaded from the old user file into an array;
// `mailer.send(message, callback)` queued a mail.
const { createRouter } = require('./router.js');
const accounts = require('./accounts.js');

function createLegacyServer({ users, mailer, clock = { now: () => Date.now() }, log = console.log }) {
  const router = createRouter();
  accounts.register(router, { users, mailer, clock, log });
  return router.server();
}

module.exports = { createLegacyServer };
