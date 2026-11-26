'use strict';
const { createApp } = require('./kit.js');
const { registerAccounts } = require('./accounts.js');

const silentLogger = { info() {}, warn() {}, error() {} };

// createServer(deps) returns an http.Server; the caller decides when to listen.
//   db       createDb() from src/db.js: all data lives there (the users were migrated into db.collection('users'))
//   mailer   { send(message) } resolving when the mail is queued
//   clock    { now() } in milliseconds since the epoch; every time comes from it
//   logger   { info, warn, error }(message, fields); optional. The logs go to the central log service.
//   config   { siteUrl }: the public origin of the web site, for example 'https://konto.example.pl'
function createServer({ db, mailer, clock = { now: () => Date.now() }, logger = silentLogger, config = {} }) {
  const app = createApp({ logger });
  app.route('GET', '/health', async () => ({ status: 200, json: { ok: true } }));
  registerAccounts(app, { db, mailer, clock, logger, config });
  return app.server();
}

module.exports = { createServer };
