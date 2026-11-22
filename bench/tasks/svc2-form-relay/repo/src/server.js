'use strict';
const http = require('node:http');

const silentLogger = { info() {}, warn() {}, error() {} };

// createServer(deps) returns an http.Server; the caller decides when to listen. docs/spec.md describes every route
// and every dependency: forms, mailer, clock, ids, logger, config.
function createServer({ forms, mailer, clock = { now: () => Date.now() }, ids, logger = silentLogger, config = {} }) {
  return http.createServer(async (req, res) => {
    const send = (status, body, headers = {}) => {
      res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers });
      res.end(JSON.stringify(body));
    };
    try {
      const path = req.url.split('?', 1)[0];

      if (req.method === 'GET' && path === '/health') return send(200, { ok: true });

      return send(404, { error: 'not found' });
    } catch (error) {
      logger.error('request failed', { method: req.method, path: req.url, error: String(error) });
      if (!res.headersSent) return send(500, { error: 'internal error' });
      res.destroy();
    }
  });
}

module.exports = { createServer };
