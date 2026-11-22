'use strict';
const http = require('node:http');
const { sendJson } = require('./http.js');

const silentLogger = { info() {}, warn() {}, error() {} };

// createServer({ store, tenants, clock, config, logger }) returns an http.Server; the caller decides when to listen.
// See docs/spec.md for the dependencies and the routes.
function createServer({ store, tenants, clock = { now: () => Date.now() }, config = {}, logger = silentLogger }) {
  return http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    try {
      if (req.method === 'GET' && url.pathname === '/health') return sendJson(res, 200, { ok: true });

      // TODO: the routes in docs/spec.md

      return sendJson(res, 404, { error: 'not found' });
    } catch (error) {
      logger.error('request failed', { method: req.method, path: url.pathname, error: error.message });
      return sendJson(res, 500, { error: 'internal error' });
    }
  });
}

module.exports = { createServer };
