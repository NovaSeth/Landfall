'use strict';
const http = require('node:http');

// createServer({ store, mailer, clock, logger, config }) returns an http.Server; the caller decides when to listen.
// See docs/spec.md for the routes and for what each dependency provides.
function createServer({ store, mailer, clock, logger, config }) {
  return http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const send = (status, body) => {
      res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      res.end(JSON.stringify(body));
    };
    try {
      if (req.method === 'GET' && url.pathname === '/health') return send(200, { ok: true });

      return send(404, { error: 'not found' });
    } catch (error) {
      logger.error(`request failed: ${error.message}`);
      return send(500, { error: 'internal error' });
    }
  });
}

module.exports = { createServer };
