'use strict';
// HTTP plumbing: problem details (RFC 9457) for errors, JSON bodies, routing, page/per_page pagination.
// docs/conventions.md is the outside view.

const MAX_BODY_BYTES = 16 * 1024;
const TYPE_BASE = 'https://problems.giving.example/';

class Problem extends Error {
  // extra: additional members, e.g. { errors: [{ pointer, detail }] }
  constructor(status, type, title, detail, extra = {}) {
    super(detail ?? title);
    this.status = status;
    this.type = `${TYPE_BASE}${type}`;
    this.title = title;
    this.detail = detail;
    this.extra = extra;
  }
}

const problems = {
  badRequest: (detail = 'the body must be a JSON object') => new Problem(400, 'bad-request', 'Bad request', detail),
  unauthenticated: () => new Problem(401, 'unauthenticated', 'Sign in required'),
  forbidden: (detail) => new Problem(403, 'forbidden', 'Not allowed', detail),
  notFound: (detail) => new Problem(404, 'not-found', 'Not found', detail),
  conflict: (detail) => new Problem(409, 'conflict', 'Conflict', detail),
  campaignClosed: () => new Problem(409, 'campaign-closed', 'Campaign closed', 'this campaign no longer takes gifts'),
  // errors: [{ pointer: '/amount/value', detail }] for body fields, [{ parameter: 'page', detail }] for query parameters
  validation: (errors) => new Problem(422, 'validation', 'Invalid request', 'some values are invalid', { errors }),
  paymentDeclined: (detail = 'the payment was declined') => new Problem(402, 'payment-declined', 'Payment declined', detail),
  paymentUnavailable: () => new Problem(502, 'payment-unavailable', 'Payment provider unavailable', 'please try again later'),
};

function send(res, status, body) {
  const text = JSON.stringify(body);
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'content-length': Buffer.byteLength(text) });
  res.end(text);
}

function sendProblem(res, problem, instance) {
  const body = { type: problem.type, title: problem.title, status: problem.status, ...(problem.detail ? { detail: problem.detail } : {}), instance, ...problem.extra };
  const text = JSON.stringify(body);
  res.writeHead(problem.status, { 'content-type': 'application/problem+json; charset=utf-8', 'cache-control': 'no-store', 'content-length': Buffer.byteLength(text) });
  res.end(text);
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let done = false;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        if (!done) { done = true; reject(problems.badRequest('the body is larger than 16 KiB')); }
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (done) return;
      done = true;
      try {
        const value = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        if (value === null || typeof value !== 'object' || Array.isArray(value)) return reject(problems.badRequest());
        resolve(value);
      } catch {
        reject(problems.badRequest());
      }
    });
    req.on('error', () => { if (!done) { done = true; reject(problems.badRequest()); } });
  });
}

function createRouter() {
  const routes = [];
  return {
    on(method, pattern, handler, { public: isPublic = false } = {}) {
      routes.push({ method, parts: pattern.split('/').filter(Boolean), handler, isPublic });
    },
    find(method, pathname) {
      const segments = pathname.split('/').filter(Boolean);
      for (const route of routes) {
        if (route.method !== method || route.parts.length !== segments.length) continue;
        const params = {};
        const ok = route.parts.every((part, i) => {
          if (!part.startsWith(':')) return part === segments[i];
          try { params[part.slice(1)] = decodeURIComponent(segments[i]); return true; } catch { return false; }
        });
        if (ok) return { handler: route.handler, params, isPublic: route.isPublic };
      }
      return null;
    },
  };
}

const PER_PAGE_DEFAULT = 20;
const PER_PAGE_MAX = 50;

// One page of an ordered array: { items, page, per_page, total }. query is a URLSearchParams.
function paginate(ordered, query) {
  const errors = [];
  const number = (name, fallback, max) => {
    const all = query.getAll(name);
    if (all.length === 0) return fallback;
    const n = all.length === 1 && /^[0-9]{1,6}$/.test(all[0]) ? Number(all[0]) : NaN;
    if (!(n >= 1 && n <= max)) { errors.push({ parameter: name, detail: `must be a whole number from 1 to ${max}` }); return fallback; }
    return n;
  };
  const page = number('page', 1, 100000);
  const perPage = number('per_page', PER_PAGE_DEFAULT, PER_PAGE_MAX);
  if (errors.length) throw problems.validation(errors);
  return { items: ordered.slice((page - 1) * perPage, page * perPage), page, per_page: perPage, total: ordered.length };
}

const newestFirst = (a, b) => (a.created_at !== b.created_at ? (a.created_at < b.created_at ? 1 : -1) : a.id < b.id ? 1 : a.id > b.id ? -1 : 0);

module.exports = { Problem, problems, send, sendProblem, readJson, createRouter, paginate, newestFirst };
