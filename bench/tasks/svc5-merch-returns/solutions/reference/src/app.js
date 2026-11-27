'use strict';
const http = require('node:http');
const { Problem, problems, readJson, send, sendProblem, createRouter } = require('./http.js');
const orders = require('./modules/orders.js');
const exchanges = require('./modules/exchanges.js');
const returns = require('./modules/returns.js');

const MODULES = [orders, exchanges, returns];
const silentLogger = { info() {}, warn() {}, error() {} };

// createApp(deps) returns an http.Server; the caller decides when to listen. Dependencies are described in
// docs/spec.md: db, auth, clock, events, payments, logger.
function createApp({ db, auth, clock = { now: () => Date.now() }, events = { publish() {} }, payments, logger = silentLogger }) {
  const router = createRouter();
  const ctx = { db, clock, events, payments, logger };
  for (const mod of MODULES) mod.register(router, ctx);

  return http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    try {
      if (req.method === 'GET' && url.pathname === '/health') return send(res, 200, { ok: true });
      const header = req.headers.authorization ?? '';
      const user = header.startsWith('Bearer ') ? auth.verify(header.slice(7)) : null;
      if (!user) throw problems.unauthenticated();
      const route = router.match(req.method, url.pathname);
      if (!route) throw problems.notFound();
      const body = req.method === 'POST' || req.method === 'PATCH' ? await readJson(req, { optional: route.options.optionalBody }) : undefined;
      const result = await route.handler({ user, params: route.params, query: url.searchParams, body });
      send(res, result.status, result.body);
    } catch (error) {
      if (error instanceof Problem) return sendProblem(res, error);
      logger.error('request failed', { method: req.method, path: url.pathname, error: String(error && error.stack) });
      if (!res.headersSent) sendProblem(res, new Problem(500, 'internal', 'Internal error'));
      else res.destroy();
    }
  });
}

module.exports = { createApp };
