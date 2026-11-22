'use strict';
const http = require('node:http');
const crypto = require('node:crypto');

const silentLogger = { info() {}, warn() {}, error() {} };

// createServer(deps) returns an http.Server; the caller decides when to listen. docs/spec.md describes every route
// and every dependency: store, users, clock, newId, logger, config.
function createServer({ store, users, clock = { now: () => Date.now() }, newId = () => crypto.randomUUID(), logger = silentLogger, config }) {
  return http.createServer(async (req, res) => {
    const send = (status, body, headers = {}) => {
      res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers });
      res.end(body === undefined ? undefined : JSON.stringify(body));
    };
    try {
      const path = req.url.split('?', 1)[0];

      if (req.method === 'GET' && path === '/health') return send(200, { ok: true });

      return send(404, { error: 'not_found' });
    } catch (error) {
      logger.error('request failed', { method: req.method, path: req.url, error: String(error) });
      if (!res.headersSent) return send(500, { error: 'internal_error' });
      res.destroy();
    }
  });
}

module.exports = { createServer };
