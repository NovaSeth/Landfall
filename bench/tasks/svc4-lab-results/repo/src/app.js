'use strict';
// createApp(deps) returns an http.Server; the caller decides when to listen.
// deps: { store, people, accessLog, clock, logger } (README.md).
// A handler returns [status, body] for JSON, or ['page', title, html`...`] for a printable HTML page.
const http = require('node:http');
const { HttpError, errors, sendJson, sendError, sendPage, readJson, createRouter } = require('./web.js');
const { appointmentRoutes } = require('./appointments.js');
const { resultRoutes } = require('./results.js');

const silent = { info() {}, warn() {}, error() {} };

function createApp({ store, people, accessLog, clock = { now: () => Date.now() }, logger = silent }) {
  const router = createRouter();
  appointmentRoutes(router);
  resultRoutes(router);

  return http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://portal.local');
    try {
      if (req.method === 'GET' && url.pathname === '/health') return sendJson(res, 200, { ok: true });
      const auth = req.headers.authorization ?? '';
      const user = auth.startsWith('Bearer ') ? people.forToken(auth.slice(7)) : null;
      if (!user) throw errors.unauthenticated();
      const route = router.match(req.method, url.pathname);
      if (!route) throw errors.notFound();
      let body;
      const ctx = { req, user, path: url.pathname, params: route.params, query: url.searchParams, store, people, accessLog, clock, logger, body: () => (body ??= readJson(req)) };
      const answer = await route.handler(ctx);
      if (answer[0] === 'page') return sendPage(res, answer[1], answer[2]);
      sendJson(res, answer[0], answer[1]);
    } catch (error) {
      if (error instanceof HttpError) return sendError(res, error);
      logger.error('request failed', { method: req.method, path: url.pathname, error: String(error?.stack ?? error) });
      if (!res.headersSent) return sendJson(res, 500, { error: 'server_error', message: 'something went wrong' });
      res.destroy();
    }
  });
}

module.exports = { createApp };
