'use strict';
const http = require('node:http');

const DEFAULT_MAX_IMPORT_BYTES = 8 * 1024 * 1024;
const silentLogger = { info() {}, warn() {}, error() {} };

// Reads a request body of at most maxBytes. Always reads the request to its end, so that the answer can be sent on
// an open connection. Resolves to { body: Buffer, tooLarge: false }, or { body: null, tooLarge: true } when the body
// is larger than maxBytes.
function readBody(req, maxBytes) {
  return new Promise((resolve) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size <= maxBytes) chunks.push(chunk);
    });
    req.on('end', () => resolve(size > maxBytes ? { body: null, tooLarge: true } : { body: Buffer.concat(chunks), tooLarge: false }));
    req.on('error', () => resolve({ body: null, tooLarge: false }));
  });
}

// createServer(deps) returns an http.Server; the caller decides when to listen. docs/spec.md describes every route
// and every dependency: store, apiKeys, clock, ids, logger, config.
function createServer({ store, apiKeys, clock = { now: () => Date.now() }, ids, logger = silentLogger, config = {} }) {
  const maxImportBytes = config.maxImportBytes ?? DEFAULT_MAX_IMPORT_BYTES;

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

module.exports = { createServer, readBody };
