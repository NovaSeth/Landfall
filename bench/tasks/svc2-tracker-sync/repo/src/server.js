'use strict';
const http = require('node:http');

const silentLogger = { info() {}, warn() {}, error() {} };
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// createServer(deps) returns an http.Server; the caller decides when to listen. docs/spec.md describes every route
// and every dependency: store, apiKeys, remote, httpGet, sleep, clock, logger.
function createServer({ store, apiKeys, remote, httpGet, sleep = wait, clock = { now: () => Date.now() }, logger = silentLogger }) {
  return http.createServer(async (req, res) => {
    const send = (status, body) => {
      res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      res.end(JSON.stringify(body));
    };
    try {
      const url = new URL(req.url, 'http://localhost');

      if (req.method === 'GET' && url.pathname === '/health') return send(200, { ok: true });

      return send(404, { error: 'not found' });
    } catch (error) {
      logger.error('request failed', { method: req.method, path: req.url, error: String(error) });
      if (!res.headersSent) return send(500, { error: 'internal error' });
      res.destroy();
    }
  });
}

module.exports = { createServer };
