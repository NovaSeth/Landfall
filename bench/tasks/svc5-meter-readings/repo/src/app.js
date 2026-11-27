'use strict';
const http = require('node:http');

// The project's HTTP layer. Modules register routes on an app; the app parses requests, identifies the caller and
// writes JSON answers. See docs/app.md.

const MAX_BODY_BYTES = 64 * 1024;
const BODY_METHODS = new Set(['POST', 'PUT', 'PATCH']);
const silentLogger = { info() {}, warn() {}, error() {} };

function compile(pattern) {
  const names = [];
  const source = pattern
    .split('/')
    .map((part) => {
      if (part.startsWith(':')) {
        names.push(part.slice(1));
        return '([^/]+)';
      }
      return part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    })
    .join('/');
  return { regex: new RegExp(`^${source}$`), names };
}

function readBody(req) {
  return new Promise((resolve) => {
    const chunks = [];
    let size = 0;
    let tooLarge = false;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) tooLarge = true;
      else chunks.push(chunk);
    });
    req.on('end', () => resolve({ tooLarge, text: Buffer.concat(chunks).toString('utf8') }));
    req.on('error', () => resolve({ tooLarge, text: '' }));
  });
}

function createApp({ auth, logger = silentLogger } = {}) {
  const routes = [];

  function route(method, pattern, handler) {
    routes.push({ method: method.toUpperCase(), ...compile(pattern), handler });
  }

  const server = http.createServer(async (req, res) => {
    const send = (status, body) => {
      if (res.headersSent) return;
      if (status === 204 || body === undefined) {
        res.writeHead(status, { 'cache-control': 'no-store' });
        res.end();
        return;
      }
      const text = JSON.stringify(body);
      res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'content-length': Buffer.byteLength(text) });
      res.end(text);
    };
    try {
      const url = new URL(req.url, 'http://app.invalid');
      const path = url.pathname;
      let params = null;
      let found = null;
      let pathMatched = false;
      for (const r of routes) {
        const m = r.regex.exec(path);
        if (!m) continue;
        pathMatched = true;
        if (r.method !== req.method) continue;
        try {
          params = Object.fromEntries(r.names.map((name, i) => [name, decodeURIComponent(m[i + 1])]));
        } catch {
          params = null;
          continue;
        }
        found = r;
        break;
      }
      if (!found) {
        req.resume();
        return send(pathMatched ? 405 : 404, { error: pathMatched ? 'METHOD_NOT_ALLOWED' : 'NOT_FOUND' });
      }

      let body;
      if (BODY_METHODS.has(req.method)) {
        const raw = await readBody(req);
        if (raw.tooLarge) return send(413, { error: 'TOO_LARGE' });
        if (raw.text.length > 0) {
          try {
            body = JSON.parse(raw.text);
          } catch {
            body = undefined;
          }
        }
      } else {
        req.resume();
      }

      const header = req.headers.authorization ?? '';
      const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
      const user = token && auth ? auth.identify(token) : null;

      const ctx = { method: req.method, path, params, query: url.searchParams, headers: req.headers, user, body };
      const answer = await found.handler(ctx);
      if (!answer || typeof answer.status !== 'number') throw new Error(`handler for ${found.method} ${path} returned no status`);
      return send(answer.status, answer.body);
    } catch (error) {
      logger.error('request failed', { method: req.method, path: req.url, error: String(error && error.stack ? error.stack : error) });
      return send(500, { error: 'INTERNAL' });
    }
  });

  return { route, server };
}

module.exports = { createApp, MAX_BODY_BYTES };
