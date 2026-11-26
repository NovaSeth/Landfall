'use strict';
// createApp(deps) returns an http.Server; the caller decides when to listen.
// deps: { store, directory, audit, clock, logger } (see README.md).
const http = require('node:http');
const { HttpError, errors, errorBody, send, readJson, createRouter } = require('./http.js');
const { shiftRoutes } = require('./shifts.js');
const { leaveRequestRoutes } = require('./leave-requests.js');
const { shiftSwapRoutes } = require('./shift-swaps.js');

const silentLogger = { info() {}, warn() {}, error() {} };

function createApp({ store, directory, audit, clock = { now: () => Date.now() }, logger = silentLogger }) {
  const deps = { store, directory, audit, clock, logger };
  const router = createRouter();
  shiftRoutes(router, deps);
  leaveRequestRoutes(router, deps);
  shiftSwapRoutes(router, deps);

  return http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://rota.local');
      if (req.method === 'GET' && url.pathname === '/health') return send(res, 200, { ok: true });

      const header = req.headers.authorization ?? '';
      const user = header.startsWith('Bearer ') ? directory.userForToken(header.slice(7)) : null;
      if (!user) throw errors.unauthenticated();

      const found = router.match(req.method, url.pathname);
      if (!found) throw errors.notFound();
      if (found.methodNotAllowed) throw new HttpError(405, 'method_not_allowed', 'this method is not allowed here');

      let bodyPromise;
      const ctx = {
        req,
        user,
        params: found.params,
        query: url.searchParams,
        // The JSON body; 400 when it is missing or not a JSON object.
        body: () => (bodyPromise ??= readJson(req)),
        // For routes whose body is optional: an empty body gives {}.
        optionalBody: () => (bodyPromise ??= req.headers['content-length'] === '0' || (!req.headers['content-length'] && !req.headers['transfer-encoding']) ? Promise.resolve({}) : readJson(req)),
      };
      const [status, body] = await found.handler(ctx);
      send(res, status, body);
    } catch (error) {
      if (error instanceof HttpError) return send(res, error.status, errorBody(error));
      logger.error('request failed', { method: req.method, path: req.url, error: String(error && error.stack || error) });
      if (!res.headersSent) return send(res, 500, { error: { code: 'internal', message: 'something went wrong' } });
      res.destroy();
    }
  });
}

module.exports = { createApp };
