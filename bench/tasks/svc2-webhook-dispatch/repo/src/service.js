'use strict';
const http = require('node:http');

const MAX_BODY_BYTES = 16 * 1024;
const silentLogger = { info() {}, warn() {}, error() {} };

// Reads a JSON request body. Resolves to undefined when the body is missing, too large or not valid JSON.
function readJson(req) {
  return new Promise((resolve) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size <= MAX_BODY_BYTES) chunks.push(chunk);
    });
    req.on('end', () => {
      if (size === 0 || size > MAX_BODY_BYTES) return resolve(undefined);
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        resolve(undefined);
      }
    });
    req.on('error', () => resolve(undefined));
  });
}

// createService(deps) returns { server, emit, runDue }. docs/spec.md describes every route, the delivery rules and
// every dependency: store, apiKeys, clock, sendRequest, resolve, logger.
function createService({ store, apiKeys, sendRequest, resolve, clock = { now: () => Date.now() }, logger = silentLogger }) {
  const server = http.createServer(async (req, res) => {
    const send = (status, body, headers = {}) => {
      res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers });
      res.end(JSON.stringify(body));
    };
    try {
      const path = req.url.split('?', 1)[0];

      if (req.method === 'GET' && path === '/health') return send(200, { ok: true });

      return send(404, { error: 'not found' });
    } catch (error) {
      logger.error('request failed', { method: req.method, error: String(error) });
      if (!res.headersSent) return send(500, { error: 'internal error' });
      res.destroy();
    }
  });

  // Records an event of a tenant: one delivery per subscribed endpoint (see docs/spec.md, Deliveries).
  async function emit(tenantId, type, data) {
    throw new Error('not implemented');
  }

  // Sends every delivery that is due. The host calls it once a second.
  async function runDue() {}

  return { server, emit, runDue };
}

module.exports = { createService, readJson };
