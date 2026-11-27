'use strict';
// The project's HTTP layer. Modules register routes; a handler is an async function that receives a context and
// returns a reply. Nothing else in the project touches req/res directly any more.
//
//   const app = createApp({ logger });
//   app.route('GET', '/v1/things/:id', async (ctx) => ({ status: 200, body: { id: ctx.params.id } }));
//   const server = app.server();   // an http.Server; the caller decides when to listen
//
// ctx:   { method, path, params, query, headers, body }
//        params  - the :name segments of the pattern, decoded
//        query   - a URLSearchParams
//        headers - the request headers (lower-case names)
//        body    - for POST, PUT and PATCH: the parsed JSON body, or undefined when it is missing or not valid JSON
// reply: { status, body, headers }
//        body    - an object or array is sent as JSON; a string is sent as it is (set content-type in headers);
//                  undefined sends no body
//        headers - extra response headers, sent as given
//
// A body larger than 64 KiB is answered with 413 before any handler runs. A request that matches no route gets 404.
// A handler that throws gets a 500 with a generic message, and the error is logged.
const http = require('node:http');

const MAX_BODY_BYTES = 64 * 1024;
const silentLogger = { info() {}, warn() {}, error() {} };

function splitPath(path) {
  return path.split('/').filter((part) => part.length > 0);
}

function match(parts, segments) {
  if (parts.length !== segments.length) return null;
  const params = {};
  for (let i = 0; i < parts.length; i += 1) {
    if (parts[i].startsWith(':')) {
      let value;
      try {
        value = decodeURIComponent(segments[i]);
      } catch {
        return null;
      }
      params[parts[i].slice(1)] = value;
    } else if (parts[i] !== segments[i]) {
      return null;
    }
  }
  return params;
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
    req.on('end', () => {
      if (tooLarge) return resolve({ tooLarge: true });
      if (size === 0) return resolve({ body: undefined });
      try {
        resolve({ body: JSON.parse(Buffer.concat(chunks).toString('utf8')) });
      } catch {
        resolve({ body: undefined });
      }
    });
    req.on('error', () => resolve({ body: undefined }));
  });
}

function send(res, reply) {
  const headers = { ...(reply.headers ?? {}) };
  const lower = new Set(Object.keys(headers).map((name) => name.toLowerCase()));
  let payload = null;
  if (reply.body !== undefined && reply.body !== null) {
    if (typeof reply.body === 'string' || Buffer.isBuffer(reply.body)) {
      payload = reply.body;
      if (!lower.has('content-type')) headers['content-type'] = 'text/plain; charset=utf-8';
    } else {
      payload = JSON.stringify(reply.body);
      if (!lower.has('content-type')) headers['content-type'] = 'application/json; charset=utf-8';
    }
  }
  res.writeHead(reply.status ?? 200, headers);
  res.end(payload ?? undefined);
}

function createApp({ logger = silentLogger } = {}) {
  const routes = [];

  function route(method, pattern, handler) {
    routes.push({ method: method.toUpperCase(), parts: splitPath(pattern), handler });
  }

  async function handle(req, res) {
    try {
      const url = new URL(req.url, 'http://app.invalid');
      const segments = splitPath(url.pathname);
      let found = null;
      for (const r of routes) {
        if (r.method !== req.method) continue;
        const params = match(r.parts, segments);
        if (params) {
          found = { route: r, params };
          break;
        }
      }
      if (!found) {
        req.resume();
        return send(res, { status: 404, body: { error: 'not found', code: 'NOT_FOUND' } });
      }
      let body;
      if (req.method === 'POST' || req.method === 'PUT' || req.method === 'PATCH') {
        const read = await readBody(req);
        if (read.tooLarge) return send(res, { status: 413, body: { error: 'payload too large', code: 'TOO_LARGE' }, headers: { connection: 'close' } });
        body = read.body;
      } else {
        req.resume();
      }
      const ctx = { method: req.method, path: url.pathname, params: found.params, query: url.searchParams, headers: req.headers, body };
      const reply = await found.route.handler(ctx);
      return send(res, reply ?? { status: 204 });
    } catch (error) {
      logger.error('unhandled error', { method: req.method, path: req.url, error: String(error && error.stack ? error.stack : error) });
      if (!res.headersSent) return send(res, { status: 500, body: { error: 'internal error', code: 'INTERNAL' } });
      res.destroy();
    }
  }

  return { route, handle, server: () => http.createServer(handle) };
}

module.exports = { createApp };
