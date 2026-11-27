'use strict';
const http = require('node:http');
const { ApiError, errors, readBody, send, createRouter } = require('./http.js');
const accounts = require('./modules/accounts.js');
const payments = require('./modules/payments.js');
const standingOrders = require('./modules/standing-orders.js');

const MODULES = [accounts, payments, standingOrders];
const silentLogger = { info() {}, warn() {}, error() {} };

// createApp(deps) returns an http.Server; the caller decides when to listen. deps: db, auth, clock, bank, logger
// (docs/spec.md). The scheduler (src/scheduler.js) gets the same db, clock, bank and logger.
function createApp({ db, auth, bank, clock = { now: () => Date.now() }, logger = silentLogger }) {
  const router = createRouter();
  const ctx = { db, bank, clock, logger };
  for (const mod of MODULES) mod.register(router, ctx);

  return http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    try {
      if (req.method === 'GET' && url.pathname === '/health') return send(res, 200, { ok: true });
      const header = req.headers.authorization ?? '';
      const user = header.startsWith('Bearer ') ? auth.verify(header.slice(7)) : null;
      if (!user) throw errors.unauthenticated();
      const route = router.match(req.method, url.pathname);
      if (!route) throw errors.notFound();
      const { value: body, raw: rawBody } = req.method === 'POST' ? await readBody(req, { optional: route.options.optionalBody }) : { value: undefined, raw: '' };
      const result = await route.handler({ user, params: route.params, query: url.searchParams, body, rawBody, headers: req.headers });
      send(res, result.status, result.body);
    } catch (error) {
      if (error instanceof ApiError) return send(res, error.status, error);
      logger.error('request failed', { method: req.method, path: url.pathname, error: String(error && error.stack) });
      if (!res.headersSent) send(res, 500, { error: { type: 'internal', message: 'Something went wrong.' } });
      else res.destroy();
    }
  });
}

module.exports = { createApp };
