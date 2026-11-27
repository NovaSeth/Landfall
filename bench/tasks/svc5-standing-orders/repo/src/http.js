'use strict';
// HTTP plumbing: errors, bodies, responses, router.

const MAX_BODY_BYTES = 16 * 1024;

class ApiError extends Error {
  // param: the request field that is wrong (validation errors report the first one).
  constructor(status, type, message, param) {
    super(message);
    this.status = status;
    this.type = type;
    this.param = param;
  }
  toJSON() {
    const error = { type: this.type, message: this.message };
    if (this.param) error.param = this.param;
    return { error };
  }
}

const errors = {
  invalid: (param, message) => new ApiError(400, 'invalid_request', message, param),
  malformed: () => new ApiError(400, 'invalid_request', 'The body must be a JSON object.'),
  unauthenticated: () => new ApiError(401, 'authentication_required', 'A valid access token is required.'),
  forbidden: (message = 'Your role on this account does not allow this.') => new ApiError(403, 'permission_denied', message),
  notFound: () => new ApiError(404, 'not_found', 'No such resource.'),
  conflict: (message) => new ApiError(409, 'conflict', message),
  idempotencyMismatch: () => new ApiError(409, 'idempotency_mismatch', 'This Idempotency-Key was used with a different request.'),
  dailyLimit: () => new ApiError(422, 'daily_limit_exceeded', "The account's daily limit for outgoing transfers would be exceeded."),
  bankUnavailable: () => new ApiError(502, 'bank_unavailable', 'The transfer could not be submitted. Nothing was debited.'),
};

function readBody(req, { optional = false } = {}) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size <= MAX_BODY_BYTES) chunks.push(chunk);
    });
    req.on('end', () => {
      if (size === 0) return optional ? resolve({ value: {}, raw: '' }) : reject(errors.malformed());
      if (size > MAX_BODY_BYTES) return reject(errors.malformed());
      const raw = Buffer.concat(chunks).toString('utf8');
      try {
        const value = JSON.parse(raw);
        if (value === null || typeof value !== 'object' || Array.isArray(value)) return reject(errors.malformed());
        resolve({ value, raw });
      } catch {
        reject(errors.malformed());
      }
    });
    req.on('error', () => reject(errors.malformed()));
  });
}

function send(res, status, body) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
}

// router.add(method, '/accounts/:accountId/payments', handler, { optionalBody }). A handler gets
// { user, params, query, body, rawBody, headers } and returns { status, body }.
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

module.exports = { ApiError, errors, readBody, send, createRouter };
