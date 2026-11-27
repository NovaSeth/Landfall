'use strict';
// HTTP plumbing shared by every module: errors, JSON bodies, responses and the router.

const MAX_BODY_BYTES = 64 * 1024;

class HttpError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

const errors = {
  badRequest: (message = 'the request body must be a JSON object') => new HttpError(400, 'bad_request', message),
  unauthenticated: () => new HttpError(401, 'unauthenticated', 'a valid bearer token is required'),
  forbidden: (message = 'you may not do this') => new HttpError(403, 'forbidden', message),
  notFound: () => new HttpError(404, 'not_found', 'no such resource'),
  invalidState: (message = 'not possible in the current state') => new HttpError(409, 'invalid_state', message),
  validation: (details) => new HttpError(422, 'validation_failed', 'the request is not valid', details),
};

// Reads the request body as a JSON object. Oversized, malformed or non-object bodies are a 400; so is a missing body,
// unless the route declared its body optional ({ optionalBody: true }), in which case a missing body reads as {}.
function readJson(req, { optionalBody = false } = {}) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let tooLarge = false;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) tooLarge = true;
      else chunks.push(chunk);
    });
    req.on('end', () => {
      if (tooLarge) return reject(errors.badRequest('the request body is too large'));
      if (size === 0) return optionalBody ? resolve({}) : reject(errors.badRequest());
      let value;
      try {
        value = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      } catch {
        return reject(errors.badRequest('the request body is not valid JSON'));
      }
      if (value === null || typeof value !== 'object' || Array.isArray(value)) return reject(errors.badRequest());
      resolve(value);
    });
    req.on('error', () => reject(errors.badRequest()));
  });
}

function send(res, status, body) {
  const headers = { 'cache-control': 'no-store' };
  if (body === undefined) {
    res.writeHead(status, headers);
    return res.end();
  }
  res.writeHead(status, { ...headers, 'content-type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(body));
}

function sendError(res, error) {
  const body = { error: { code: error.code, message: error.message } };
  if (error.details) body.error.details = error.details;
  send(res, error.status, body);
}

// A tiny router. Patterns are paths with ":name" segments: router.add('POST', '/requisitions/:id/submit', handler,
// { optionalBody: true }). A handler receives { user, params, query, body, req } (body only for POST, PUT and PATCH)
// and returns { status, body }.
function createRouter() {
  const routes = [];
  return {
    add(method, pattern, handler, options = {}) {
      routes.push({ method, parts: pattern.split('/').filter(Boolean), handler, options });
    },
    match(method, path) {
      const segments = path.split('/').filter(Boolean);
      for (const route of routes) {
        if (route.method !== method || route.parts.length !== segments.length) continue;
        const params = {};
        let ok = true;
        for (let i = 0; i < segments.length && ok; i += 1) {
          const part = route.parts[i];
          if (part.startsWith(':')) {
            try {
              params[part.slice(1)] = decodeURIComponent(segments[i]);
            } catch {
              ok = false;
            }
          } else if (part !== segments[i]) ok = false;
        }
        if (ok) return { handler: route.handler, params, options: route.options };
      }
      return null;
    },
  };
}

module.exports = { HttpError, errors, readJson, send, sendError, createRouter, MAX_BODY_BYTES };
