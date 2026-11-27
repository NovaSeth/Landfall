'use strict';
const http = require('node:http');
const { HttpError, errors, readJson, send, sendError, createRouter } = require('./http.js');
const suppliers = require('./modules/suppliers.js');
const requisitions = require('./modules/requisitions.js');
const purchaseOrders = require('./modules/purchase-orders.js');

const MODULES = [suppliers, requisitions, purchaseOrders];
const silentLogger = { info() {}, warn() {}, error() {} };
const WITH_BODY = new Set(['POST', 'PUT', 'PATCH']);

// createApp(deps) returns an http.Server; the caller decides when to listen. docs/spec.md describes the
// dependencies: db, tokens, clock, audit, logger.
function createApp({ db, tokens, clock = { now: () => Date.now() }, audit = { record() {} }, logger = silentLogger }) {
  const router = createRouter();
  const ctx = { db, clock, audit, logger };
  for (const mod of MODULES) mod.register(router, ctx);

  return http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    try {
      if (req.method === 'GET' && url.pathname === '/health') return send(res, 200, { ok: true });

      const header = req.headers.authorization ?? '';
      const user = header.startsWith('Bearer ') ? tokens.lookup(header.slice(7)) : null;
      if (!user) throw errors.unauthenticated();

      const route = router.match(req.method, url.pathname);
      if (!route) throw errors.notFound();
      const body = WITH_BODY.has(req.method) ? await readJson(req, route.options) : undefined;
      const result = await route.handler({ user, params: route.params, query: url.searchParams, body, req });
      send(res, result.status, result.body);
      logger.info('request', { method: req.method, path: url.pathname, status: result.status, user: user.id });
    } catch (error) {
      if (error instanceof HttpError) {
        sendError(res, error);
        return;
      }
      logger.error('request failed', { method: req.method, path: url.pathname, error: String(error && error.stack) });
      if (!res.headersSent) sendError(res, new HttpError(500, 'internal', 'something went wrong'));
      else res.destroy();
    }
  });
}

module.exports = { createApp };
