'use strict';
// createApp(deps) returns an http.Server; the caller decides when to listen.
// deps: { store, directory, clock, logger } (README.md).
const http = require('node:http');
const { ApiError, fail, reply, errorPayload, readText, parseObject, createRouter } = require('./http.js');
const { adjustmentRoutes } = require('./adjustments.js');
const { stockRoutes } = require('./stock.js');
const { transferRoutes } = require('./transfers.js');

const quiet = { info() {}, warn() {}, error() {} };

function createApp({ store, directory, clock = { now: () => Date.now() }, logger = quiet }) {
  const router = createRouter();
  adjustmentRoutes(router);
  stockRoutes(router);
  transferRoutes(router);

  return http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://inventory.local');
      if (req.method === 'GET' && url.pathname === '/health') return reply(res, 200, { status: 'ok' });

      const auth = req.headers.authorization ?? '';
      const user = auth.startsWith('Bearer ') ? directory.userForToken(auth.slice(7)) : null;
      if (!user) throw fail.unauthorized();

      const route = router.find(req.method, url.pathname);
      if (!route) throw fail.notFound('route');
      if (route.wrongMethod) throw new ApiError(405, 'method_not_allowed', 'method not allowed');

      let text;
      const rawBody = () => (text ??= readText(req));
      const ctx = {
        req,
        path: url.pathname,
        query: url.searchParams,
        params: route.params,
        user,
        store,
        directory,
        clock,
        logger,
        rawBody,
        // The body as a JSON object (400 malformed_body otherwise).
        body: async () => parseObject(await rawBody()),
      };
      const [status, body] = await route.handler(ctx);
      reply(res, status, body);
    } catch (error) {
      if (error instanceof ApiError) return reply(res, error.status, errorPayload(error));
      logger.error('unhandled error', { method: req.method, path: req.url, error: String(error?.stack ?? error) });
      if (!res.headersSent) return reply(res, 500, { error: { code: 'internal', message: 'internal error' } });
      res.destroy();
    }
  });
}

module.exports = { createApp };
