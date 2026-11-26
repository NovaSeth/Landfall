'use strict';
// The project's new HTTP layer. Modules register routes on a router; a handler is an async function that gets a
// request context and returns a plain response object. The router does the HTTP work: matching, decoding path
// parameters, reading JSON bodies, authentication and turning unexpected errors into a generic 500.
//
//   router.get('/things/:id', async (ctx) => ({ status: 200, body: { id: ctx.params.id } }));
//
// ctx:      { method, path, params, query, headers, user, body }
//   params  path parameters, percent-decoded (a parameter is one path segment before decoding)
//   query   a URLSearchParams
//   headers the request headers (lower-case names)
//   user    what authenticate(token) returned for "Authorization: Bearer <token>", or null
//   body    the parsed JSON body for POST, PUT and PATCH, or undefined when the request had none
//
// response: { status, body?, text?, headers? }
//   body    serialised as JSON (content-type: application/json; charset=utf-8)
//   text    sent as it is; set the content-type in headers
//   neither: an empty response (for 204)
//
// The router answers on its own: 404 NOT_FOUND for an unknown route, 400 BAD_INPUT for a body that is not valid
// JSON or a path that is not valid percent-encoding, 413 PAYLOAD_TOO_LARGE for a body over maxBodyBytes, and
// 500 INTERNAL when a handler throws or rejects (the error is logged, the client gets a generic message).
const silentLogger = { info() {}, warn() {}, error() {} };
const BODY_METHODS = new Set(['POST', 'PUT', 'PATCH']);

const errorBody = (code, message) => ({ error: { code, message } });

function compile(pattern) {
  const parts = pattern.split('/').filter(Boolean);
  return (segments) => {
    if (segments.length !== parts.length) return null;
    const params = {};
    for (let i = 0; i < parts.length; i += 1) {
      if (parts[i].startsWith(':')) params[parts[i].slice(1)] = segments[i];
      else if (parts[i] !== segments[i]) return null;
    }
    return params;
  };
}

function readBody(req, maxBytes) {
  return new Promise((resolve) => {
    const chunks = [];
    let size = 0;
    let tooLarge = false;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) tooLarge = true;
      else chunks.push(chunk);
    });
    req.on('end', () => resolve({ tooLarge, raw: Buffer.concat(chunks) }));
    req.on('error', () => resolve({ tooLarge, raw: Buffer.alloc(0), failed: true }));
  });
}

function createRouter({ authenticate = () => null, logger = silentLogger, maxBodyBytes = 16 * 1024 } = {}) {
  const routes = [];
  const add = (method) => (pattern, handler) => {
    routes.push({ method, pattern, match: compile(pattern), handler });
  };

  function send(res, response) {
    const headers = { 'cache-control': 'no-store', ...(response.headers ?? {}) };
    let payload = '';
    if (response.text !== undefined) {
      payload = String(response.text);
    } else if (response.body !== undefined) {
      payload = JSON.stringify(response.body);
      headers['content-type'] = 'application/json; charset=utf-8';
    }
    res.writeHead(response.status, headers);
    res.end(payload);
  }

  async function handle(req, res) {
    try {
      const url = new URL(req.url, 'http://localhost');
      let segments;
      try {
        segments = url.pathname.split('/').filter(Boolean).map((s) => decodeURIComponent(s));
      } catch {
        return send(res, { status: 400, body: errorBody('BAD_INPUT', 'invalid path') });
      }
      let route = null;
      let params = null;
      for (const candidate of routes) {
        if (candidate.method !== req.method) continue;
        params = candidate.match(segments);
        if (params) { route = candidate; break; }
      }
      if (!route) {
        req.resume();
        return send(res, { status: 404, body: errorBody('NOT_FOUND', 'not found') });
      }

      let body;
      if (BODY_METHODS.has(req.method)) {
        const read = await readBody(req, maxBodyBytes);
        if (read.tooLarge) {
          res.setHeader('connection', 'close');
          return send(res, { status: 413, body: errorBody('PAYLOAD_TOO_LARGE', 'request body too large') });
        }
        if (read.raw.length > 0) {
          try {
            body = JSON.parse(read.raw.toString('utf8'));
          } catch {
            return send(res, { status: 400, body: errorBody('BAD_INPUT', 'invalid JSON body') });
          }
        }
      } else {
        req.resume();
      }

      const auth = /^Bearer (\S{1,256})$/.exec(req.headers.authorization ?? '');
      const user = auth ? (await authenticate(auth[1])) ?? null : null;
      const ctx = { method: req.method, path: url.pathname, params, query: url.searchParams, headers: req.headers, user, body };
      const response = await route.handler(ctx);
      if (!response || typeof response.status !== 'number') throw new Error(`handler for ${route.method} ${route.pattern} returned no response`);
      return send(res, response);
    } catch (error) {
      logger.error('unhandled error', { method: req.method, path: req.url, error: String(error && error.stack ? error.stack : error) });
      if (!res.headersSent) return send(res, { status: 500, body: errorBody('INTERNAL', 'internal error') });
      res.destroy();
    }
  }

  return {
    get: add('GET'),
    post: add('POST'),
    put: add('PUT'),
    patch: add('PATCH'),
    delete: add('DELETE'),
    handle,
  };
}

module.exports = { createRouter, errorBody };
