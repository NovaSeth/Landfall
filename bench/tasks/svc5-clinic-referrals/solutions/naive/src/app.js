'use strict';
const http = require('node:http');
const { ApiError, fail, readJson, sendJson, sendError, createRouter } = require('./http.js');
const patients = require('./modules/patients.js');
const providers = require('./modules/providers.js');
const appointments = require('./modules/appointments.js');
const referrals = require('./modules/referrals.js');

const MODULES = [patients, providers, appointments, referrals];
const silentLogger = { info() {}, warn() {}, error() {} };

// createApp(deps) returns an http.Server; the caller decides when to listen. See docs/spec.md for the dependencies:
// db, sessions, clock, accessLog, mailer, logger.
function createApp({ db, sessions, clock = { now: () => Date.now() }, accessLog = { record() {} }, mailer, logger = silentLogger }) {
  const router = createRouter();
  const ctx = { db, clock, accessLog, mailer, logger };
  for (const mod of MODULES) mod.register(router, ctx);

  return http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    try {
      if (req.method === 'GET' && url.pathname === '/health') return sendJson(res, 200, { ok: true });
      const header = req.headers.authorization ?? '';
      const user = header.startsWith('Bearer ') ? sessions.resolve(header.slice(7)) : null;
      if (!user) throw fail.unauthorized();
      const route = router.match(req.method, url.pathname);
      if (!route) throw fail.notFound();
      const body = req.method === 'POST' || req.method === 'PATCH' ? await readJson(req, { optional: route.options.optionalBody }) : undefined;
      const result = await route.handler({ user, params: route.params, query: url.searchParams, body, res });
      if (result) sendJson(res, result.status, result.body);
      logger.info('request', { method: req.method, path: url.pathname, user: user.id, status: res.statusCode });
    } catch (error) {
      if (error instanceof ApiError) return sendError(res, error);
      logger.error('request failed', { method: req.method, path: url.pathname, error: String(error && error.stack) });
      if (!res.headersSent) sendError(res, new ApiError(500, 'internal', 'Something went wrong.'));
      else res.destroy();
    }
  });
}

module.exports = { createApp };
