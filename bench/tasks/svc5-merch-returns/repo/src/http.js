'use strict';
// HTTP plumbing: problem details (RFC 9457), JSON bodies, responses and the router.

const MAX_BODY_BYTES = 32 * 1024;
const PROBLEM_BASE = 'https://merchdesk.example/problems/';

class Problem extends Error {
  // kind: the last part of the problem type URI ("validation", "not-found", ...).
  constructor(status, kind, title, extra = {}) {
    super(title);
    this.status = status;
    this.kind = kind;
    this.title = title;
    this.extra = extra;
  }
  toJSON() {
    return { type: `${PROBLEM_BASE}${this.kind}`, title: this.title, status: this.status, ...this.extra };
  }
}

const problems = {
  malformed: (detail = 'the body must be a JSON object') => new Problem(400, 'malformed-body', 'Malformed request body', { detail }),
  unauthenticated: () => new Problem(401, 'unauthenticated', 'Authentication required'),
  forbidden: (detail) => new Problem(403, 'forbidden', 'Not allowed', detail ? { detail } : {}),
  notFound: () => new Problem(404, 'not-found', 'Not found'),
  conflict: (detail) => new Problem(409, 'conflict', 'Not possible in the current state', { detail }),
  // errors: [{ pointer: '/quantity', detail }] for body fields, [{ parameter: 'perPage', detail }] for query parameters.
  validation: (errors) => new Problem(422, 'validation', 'Invalid request', { errors }),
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
      if (size > MAX_BODY_BYTES) return reject(problems.malformed('the body is larger than 32 KiB'));
      if (size === 0) return optional ? resolve({}) : reject(problems.malformed());
      let value;
      try {
        value = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      } catch {
        return reject(problems.malformed('the body is not valid JSON'));
      }
      if (value === null || typeof value !== 'object' || Array.isArray(value)) return reject(problems.malformed());
      resolve(value);
    });
    req.on('error', () => reject(problems.malformed()));
  });
}

function send(res, status, body) {
  if (body === undefined) {
    res.writeHead(status);
    return res.end();
  }
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(body));
}

function sendProblem(res, problem) {
  res.writeHead(problem.status, { 'content-type': 'application/problem+json; charset=utf-8' });
  res.end(JSON.stringify(problem));
}

// router.add('POST', '/exchanges/:id/approve', handler, { optionalBody: true }). A handler gets
// { user, params, query, body } and returns { status, body }.
function createRouter() {
  const routes = [];
  return {
    add(method, pattern, handler, options = {}) {
      routes.push({ method, parts: pattern.split('/').filter(Boolean), handler, options });
    },
    match(method, path) {
      const segments = path.split('/').filter(Boolean);
      outer: for (const route of routes) {
        if (route.method !== method || route.parts.length !== segments.length) continue;
        const params = {};
        for (let i = 0; i < segments.length; i += 1) {
          const part = route.parts[i];
          if (part.startsWith(':')) {
            try {
              params[part.slice(1)] = decodeURIComponent(segments[i]);
            } catch {
              continue outer;
            }
          } else if (part !== segments[i]) continue outer;
        }
        return { handler: route.handler, params, options: route.options };
      }
      return null;
    },
  };
}

module.exports = { Problem, problems, readJson, send, sendProblem, createRouter, PROBLEM_BASE };
