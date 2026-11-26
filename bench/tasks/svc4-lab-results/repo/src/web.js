'use strict';
// HTTP plumbing shared by the modules: errors, JSON bodies, routing, limit/offset pages, and HTML pages for printing.
// docs/conventions.md is the outside view.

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
  badBody: () => new HttpError(400, 'bad_body', 'the body must be a JSON object'),
  validation: (fields) => new HttpError(400, 'validation_error', 'some fields are invalid', fields),
  unauthenticated: () => new HttpError(401, 'unauthenticated', 'please sign in'),
  forbidden: (message = 'not allowed') => new HttpError(403, 'forbidden', message),
  notFound: () => new HttpError(404, 'not_found', 'not found'),
  conflict: (message) => new HttpError(409, 'conflict', message),
};

const BASE_HEADERS = { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' };

function sendJson(res, status, body) {
  const text = JSON.stringify(body);
  res.writeHead(status, { ...BASE_HEADERS, 'content-type': 'application/json; charset=utf-8', 'content-length': Buffer.byteLength(text) });
  res.end(text);
}

function sendError(res, error) {
  const body = { error: error.code, message: error.message };
  if (error.fields) body.fields = error.fields;
  sendJson(res, error.status, body);
}

// HTML for printable pages. Use the `html` tag for every piece of markup: interpolated values are escaped, nested
// html`` results are kept as they are.
class Markup { constructor(text) { this.text = text; } toString() { return this.text; } }
const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ESCAPES[c]);
function html(strings, ...values) {
  let out = strings[0];
  values.forEach((value, i) => {
    const parts = Array.isArray(value) ? value : [value];
    out += parts.map((part) => (part instanceof Markup ? part.text : escapeHtml(part))).join('') + strings[i + 1];
  });
  return new Markup(out);
}

function sendPage(res, title, body) {
  const doc = html`<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title><style>body{font:14px/1.4 sans-serif;margin:2cm}</style></head><body>${body}</body></html>`.text;
  res.writeHead(200, {
    ...BASE_HEADERS,
    'content-type': 'text/html; charset=utf-8',
    'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'",
    'content-length': Buffer.byteLength(doc),
  });
  res.end(doc);
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let done = false;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) { if (!done) { done = true; reject(errors.badBody()); } return; }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (done) return;
      done = true;
      try {
        const value = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        if (value === null || typeof value !== 'object' || Array.isArray(value)) return reject(errors.badBody());
        resolve(value);
      } catch {
        reject(errors.badBody());
      }
    });
    req.on('error', () => { if (!done) { done = true; reject(errors.badBody()); } });
  });
}

function createRouter() {
  const routes = [];
  return {
    add(method, pattern, handler) { routes.push({ method, parts: pattern.split('/').filter(Boolean), handler }); },
    match(method, pathname) {
      const segments = pathname.split('/').filter(Boolean);
      for (const route of routes) {
        if (route.method !== method || route.parts.length !== segments.length) continue;
        const params = {};
        const ok = route.parts.every((part, i) => {
          if (!part.startsWith(':')) return part === segments[i];
          try { params[part.slice(1)] = decodeURIComponent(segments[i]); return true; } catch { return false; }
        });
        if (ok) return { handler: route.handler, params };
      }
      return null;
    },
  };
}

// limit (1..100, default 50) and offset (from 0) over an ordered array: { results, count, next }. `next` is the path
// and query of the next page, or null.
function pageOf(ordered, ctx) {
  const fields = {};
  const read = (name, fallback, min, max) => {
    const all = ctx.query.getAll(name);
    if (all.length === 0) return fallback;
    const n = all.length === 1 && /^[0-9]{1,7}$/.test(all[0]) ? Number(all[0]) : NaN;
    if (!(n >= min && n <= max)) { fields[name] = `must be a whole number from ${min} to ${max}`; return fallback; }
    return n;
  };
  const limit = read('limit', 50, 1, 100);
  const offset = read('offset', 0, 0, 1_000_000);
  if (Object.keys(fields).length) throw errors.validation(fields);
  const results = ordered.slice(offset, offset + limit);
  const more = offset + limit < ordered.length;
  return { results, count: ordered.length, next: more ? `${ctx.path}?limit=${limit}&offset=${offset + limit}` : null };
}

const newestFirst = (a, b) => (a.created_at !== b.created_at ? (a.created_at < b.created_at ? 1 : -1) : a.id < b.id ? 1 : a.id > b.id ? -1 : 0);

module.exports = { HttpError, errors, sendJson, sendError, sendPage, html, escapeHtml, readJson, createRouter, pageOf, newestFirst };
