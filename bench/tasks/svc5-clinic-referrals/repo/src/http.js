'use strict';
// HTTP plumbing: errors, JSON bodies, responses, the router.

const MAX_BODY_BYTES = 64 * 1024;

// Headers on every answer of this service. Patient data must not stay in browser or proxy caches.
const BASE_HEADERS = {
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
};

class ApiError extends Error {
  constructor(status, code, message, fields) {
    super(message);
    this.status = status;
    this.code = code;
    this.fields = fields;
  }
}

const fail = {
  // fields: { fieldName: 'what is wrong' }
  invalid: (fields) => new ApiError(400, 'invalid', 'Some fields are not valid.', fields),
  malformed: () => new ApiError(400, 'malformed', 'The body must be a JSON object.'),
  unauthorized: () => new ApiError(401, 'unauthorized', 'Sign in first.'),
  forbidden: () => new ApiError(403, 'forbidden', 'Your role does not allow this.'),
  notFound: () => new ApiError(404, 'not_found', 'Not found.'),
  conflict: (message) => new ApiError(409, 'conflict', message),
};

function readJson(req, { optional = false } = {}) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size <= MAX_BODY_BYTES) chunks.push(chunk);
    });
    req.on('end', () => {
      if (size === 0) return optional ? resolve({}) : reject(fail.malformed());
      if (size > MAX_BODY_BYTES) return reject(fail.malformed());
      try {
        const value = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        if (value === null || typeof value !== 'object' || Array.isArray(value)) return reject(fail.malformed());
        resolve(value);
      } catch {
        reject(fail.malformed());
      }
    });
    req.on('error', () => reject(fail.malformed()));
  });
}

function sendJson(res, status, body) {
  if (body === undefined) {
    res.writeHead(status, BASE_HEADERS);
    return res.end();
  }
  res.writeHead(status, { ...BASE_HEADERS, 'content-type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(body));
}

function sendError(res, error) {
  const body = { error: error.code, message: error.message };
  if (error.fields) body.fields = error.fields;
  sendJson(res, error.status, body);
}

// router.add(method, '/patients/:id/appointments', handler, { optionalBody }). A handler gets
// { user, params, query, body, res } and returns { status, body } (sent as JSON), or sends the answer itself
// through `res` and returns nothing.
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
        const ok = route.parts.every((part, i) => {
          if (!part.startsWith(':')) return part === segments[i];
          try {
            params[part.slice(1)] = decodeURIComponent(segments[i]);
            return true;
          } catch {
            return false;
          }
        });
        if (ok) return { handler: route.handler, params, options: route.options };
      }
      return null;
    },
  };
}

module.exports = { ApiError, fail, readJson, sendJson, sendError, createRouter, BASE_HEADERS };
