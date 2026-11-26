'use strict';
// HTTP plumbing shared by every module: API errors, strict JSON bodies, routing and page tokens.
// docs/api-conventions.md is the outside view of all of this.

const MAX_BODY_BYTES = 64 * 1024;

class ApiError extends Error {
  // details: [{ field, issue }] for validation errors
  constructor(status, code, message, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

const fail = {
  validation: (details) => new ApiError(400, 'validation_failed', 'the request is not valid', details),
  malformed: (message = 'the body must be a JSON object') => new ApiError(400, 'malformed_body', message),
  unauthorized: () => new ApiError(401, 'unauthorized', 'a valid access token is required'),
  forbidden: (message = 'your role does not allow this') => new ApiError(403, 'forbidden', message),
  notFound: (what = 'resource') => new ApiError(404, 'not_found', `${what} not found`),
  state: (code, message) => new ApiError(409, code, message),
  unprocessable: (code, message) => new ApiError(422, code, message),
};

function reply(res, status, body, headers = {}) {
  const base = { 'cache-control': 'no-store', ...headers };
  if (body === undefined) {
    res.writeHead(status, base);
    return res.end();
  }
  const text = JSON.stringify(body);
  res.writeHead(status, { ...base, 'content-type': 'application/json; charset=utf-8', 'content-length': Buffer.byteLength(text) });
  res.end(text);
}

function errorPayload(error) {
  const body = { code: error.code, message: error.message };
  if (error.details) body.details = error.details;
  return { error: body };
}

// The raw body text, at most 64 KiB. Rejects with malformed_body when it is larger.
function readText(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let over = false;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        if (!over) { over = true; reject(fail.malformed('the body is larger than 64 KiB')); }
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => { if (!over) resolve(Buffer.concat(chunks).toString('utf8')); });
    req.on('error', () => { if (!over) reject(fail.malformed()); });
  });
}

function parseObject(text) {
  let value;
  try { value = JSON.parse(text); } catch { throw fail.malformed(); }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) throw fail.malformed();
  return value;
}

function createRouter() {
  const routes = [];
  return {
    on(method, pattern, handler) {
      routes.push({ method, parts: pattern.split('/').filter(Boolean), handler });
    },
    find(method, pathname) {
      const segments = pathname.split('/').filter(Boolean);
      let samePath = false;
      for (const route of routes) {
        if (route.parts.length !== segments.length) continue;
        const params = {};
        const ok = route.parts.every((part, i) => {
          if (!part.startsWith(':')) return part === segments[i];
          try { params[part.slice(1)] = decodeURIComponent(segments[i]); return true; } catch { return false; }
        });
        if (!ok) continue;
        samePath = true;
        if (route.method === method) return { handler: route.handler, params };
      }
      return samePath ? { wrongMethod: true } : null;
    },
  };
}

const PAGE_SIZE_DEFAULT = 50;
const PAGE_SIZE_MAX = 200;

// One page of an ordered array: { data, next_page_token }. query is a URLSearchParams. The token is opaque.
function page(ordered, query) {
  const details = [];
  let size = PAGE_SIZE_DEFAULT;
  const sizes = query.getAll('page_size');
  if (sizes.length > 1) details.push({ field: 'page_size', issue: 'repeated' });
  else if (sizes.length === 1) {
    size = /^[0-9]{1,4}$/.test(sizes[0]) ? Number(sizes[0]) : NaN;
    if (!(size >= 1 && size <= PAGE_SIZE_MAX)) details.push({ field: 'page_size', issue: 'out_of_range' });
  }
  let from = 0;
  const tokens = query.getAll('page_token');
  if (tokens.length > 1) details.push({ field: 'page_token', issue: 'repeated' });
  else if (tokens.length === 1) {
    const last = decodeToken(tokens[0]);
    const index = last === null ? -1 : ordered.findIndex((item) => item.id === last);
    if (index < 0) details.push({ field: 'page_token', issue: 'invalid' });
    else from = index + 1;
  }
  if (details.length) throw fail.validation(details);
  const data = ordered.slice(from, from + size);
  const more = from + size < ordered.length;
  return { data, next_page_token: more ? encodeToken(data[data.length - 1].id) : null };
}

const encodeToken = (id) => Buffer.from(JSON.stringify({ after: id })).toString('base64url');
function decodeToken(token) {
  if (!/^[A-Za-z0-9_-]{1,400}$/.test(token)) return null;
  try {
    const value = JSON.parse(Buffer.from(token, 'base64url').toString('utf8'));
    return value && typeof value.after === 'string' ? value.after : null;
  } catch {
    return null;
  }
}

// Newest first: created_at descending, then id descending.
const newestFirst = (a, b) => (a.created_at !== b.created_at ? (a.created_at < b.created_at ? 1 : -1) : a.id < b.id ? 1 : a.id > b.id ? -1 : 0);

module.exports = { ApiError, fail, reply, errorPayload, readText, parseObject, createRouter, page, newestFirst };
