'use strict';
// HTTP plumbing shared by every module: errors, JSON bodies, a small router and cursor pagination.
// docs/conventions.md describes what the API looks like from the outside.

const MAX_BODY_BYTES = 32 * 1024;

class HttpError extends Error {
  constructor(status, code, message, fields) {
    super(message);
    this.status = status;
    this.code = code;
    this.fields = fields;
  }
}

const errors = {
  badRequest: (message = 'the body must be a JSON object') => new HttpError(400, 'bad_request', message),
  unauthenticated: () => new HttpError(401, 'unauthenticated', 'sign in first'),
  forbidden: (message = 'you may not do this') => new HttpError(403, 'forbidden', message),
  notFound: (message = 'not found') => new HttpError(404, 'not_found', message),
  conflict: (message) => new HttpError(409, 'conflict', message),
  // fields: { <field name>: <what is wrong with it> }
  invalid: (fields) => new HttpError(422, 'invalid', 'some fields are invalid', fields),
};

function errorBody(error) {
  const body = { code: error.code, message: error.message };
  if (error.fields) body.fields = error.fields;
  return { error: body };
}

function send(res, status, body) {
  if (body === undefined) {
    res.writeHead(status, { 'cache-control': 'no-store' });
    return res.end();
  }
  const text = JSON.stringify(body);
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'content-length': Buffer.byteLength(text) });
  res.end(text);
}

// The request body as a plain object. Throws 400 when it is missing, larger than 32 KiB, not JSON or not an object.
function readJson(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let failed = false;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES && !failed) {
        failed = true;
        reject(errors.badRequest('the body is larger than 32 KiB'));
        req.resume();
        return;
      }
      if (!failed) chunks.push(chunk);
    });
    req.on('end', () => {
      if (failed) return;
      let value;
      try {
        value = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      } catch {
        return reject(errors.badRequest());
      }
      if (value === null || typeof value !== 'object' || Array.isArray(value)) return reject(errors.badRequest());
      resolve(value);
    });
    req.on('error', () => { if (!failed) reject(errors.badRequest()); });
  });
}

// Routes are '/leave-requests/:id/approve' style patterns. A handler gets ctx and returns [status, body].
function createRouter() {
  const routes = [];
  return {
    add(method, pattern, handler) {
      const parts = pattern.split('/').filter(Boolean);
      routes.push({ method, parts, handler });
    },
    match(method, path) {
      const segments = path.split('/').filter(Boolean);
      let pathMatched = false;
      for (const route of routes) {
        if (route.parts.length !== segments.length) continue;
        const params = {};
        let ok = true;
        for (let i = 0; i < segments.length && ok; i += 1) {
          if (route.parts[i].startsWith(':')) {
            try { params[route.parts[i].slice(1)] = decodeURIComponent(segments[i]); } catch { ok = false; }
          } else ok = route.parts[i] === segments[i];
        }
        if (!ok) continue;
        pathMatched = true;
        if (route.method === method) return { handler: route.handler, params };
      }
      return pathMatched ? { methodNotAllowed: true } : null;
    },
  };
}

const DEFAULT_LIMIT = 25;
const MAX_LIMIT = 100;

// Cursor pagination over an already ordered array. query is a URLSearchParams.
// Returns { items, nextCursor }; throws 422 for a bad limit or cursor. The cursor is opaque to clients.
function paginate(ordered, query) {
  const fields = {};
  let limit = DEFAULT_LIMIT;
  const rawLimit = query.getAll('limit');
  if (rawLimit.length > 1 || (rawLimit.length === 1 && !/^[0-9]{1,3}$/.test(rawLimit[0]))) fields.limit = `must be a whole number from 1 to ${MAX_LIMIT}`;
  else if (rawLimit.length === 1) {
    limit = Number(rawLimit[0]);
    if (limit < 1 || limit > MAX_LIMIT) fields.limit = `must be a whole number from 1 to ${MAX_LIMIT}`;
  }
  let start = 0;
  const rawCursor = query.getAll('cursor');
  if (rawCursor.length > 1) fields.cursor = 'is not a cursor this list gave out';
  else if (rawCursor.length === 1) {
    const afterId = decodeCursor(rawCursor[0]);
    const index = afterId === null ? -1 : ordered.findIndex((item) => item.id === afterId);
    if (index < 0) fields.cursor = 'is not a cursor this list gave out';
    else start = index + 1;
  }
  if (Object.keys(fields).length) throw errors.invalid(fields);
  const items = ordered.slice(start, start + limit);
  const more = start + limit < ordered.length;
  return { items, nextCursor: more ? encodeCursor(items[items.length - 1].id) : null };
}

function encodeCursor(id) {
  return Buffer.from(`after:${id}`, 'utf8').toString('base64url');
}

function decodeCursor(text) {
  if (typeof text !== 'string' || !/^[A-Za-z0-9_-]{1,200}$/.test(text)) return null;
  const decoded = Buffer.from(text, 'base64url').toString('utf8');
  return decoded.startsWith('after:') ? decoded.slice(6) : null;
}

// Newest first: createdAt descending, then id descending, so that equal timestamps still have one order.
function newestFirst(a, b) {
  if (a.createdAt !== b.createdAt) return a.createdAt < b.createdAt ? 1 : -1;
  return a.id < b.id ? 1 : a.id > b.id ? -1 : 0;
}

module.exports = { HttpError, errors, errorBody, send, readJson, createRouter, paginate, newestFirst, MAX_BODY_BYTES };
