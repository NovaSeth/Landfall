'use strict';
// createApp(deps) returns an http.Server; the caller decides when to listen.
// deps: { store, people, campaigns, payments, clock, logger } (README.md).
const http = require('node:http');
const { Problem, problems, send, sendProblem, readJson, createRouter } = require('./http.js');
const { campaignRoutes } = require('./campaigns.js');
const { donationRoutes } = require('./donations.js');
const { pledgeRoutes } = require('./pledges.js');

const silent = { info() {}, warn() {}, error() {} };

function createApp({ store, people, campaigns, payments, clock = { now: () => Date.now() }, logger = silent }) {
  const router = createRouter();
  campaignRoutes(router);
  donationRoutes(router);
  pledgeRoutes(router);

  return http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://giving.local');
    try {
      if (req.method === 'GET' && url.pathname === '/health') return send(res, 200, { ok: true });
      const route = router.find(req.method, url.pathname);
      if (!route) throw problems.notFound('no such route');

      const auth = req.headers.authorization ?? '';
      const user = auth.startsWith('Bearer ') ? people.forToken(auth.slice(7)) : null;
      if (!user && !route.isPublic) throw problems.unauthenticated();

      let body;
      const ctx = { req, user, params: route.params, query: url.searchParams, store, people, campaigns, payments, clock, logger, body: () => (body ??= readJson(req)) };
      const [status, payload] = await route.handler(ctx);
      send(res, status, payload);
    } catch (error) {
      if (error instanceof Problem) return sendProblem(res, error, url.pathname);
      logger.error('unhandled error', { method: req.method, path: url.pathname, error: String(error?.stack ?? error) });
      if (!res.headersSent) return sendProblem(res, new Problem(500, 'internal', 'Internal error', 'something went wrong'), url.pathname);
      res.destroy();
    }
  });
}

module.exports = { createApp };
