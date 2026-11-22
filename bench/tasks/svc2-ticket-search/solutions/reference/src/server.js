'use strict';
const http = require('node:http');
const { search, suggest } = require('./search.js');

const MAX_BODY_BYTES = 64 * 1024;
const silentLogger = { info() {}, warn() {}, error() {} };
const STATUSES = new Set(['open', 'pending', 'solved', 'closed']);
const PRIORITIES = new Set(['low', 'normal', 'high', 'urgent']);
const TAG = /^[A-Za-z0-9_-]{1,40}$/;
const AGENT_FIELDS = new Set(['status', 'priority', 'tags', 'assignee', 'internalNote']);
const AUTHOR_FIELDS = new Set(['subject', 'body']);

// Reads a JSON request body. Resolves to undefined when the body is missing, too large or not valid JSON.
function readJson(req) {
  return new Promise((resolve) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size <= MAX_BODY_BYTES) chunks.push(chunk);
    });
    req.on('end', () => {
      if (size === 0 || size > MAX_BODY_BYTES) return resolve(undefined);
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        resolve(undefined);
      }
    });
    req.on('error', () => resolve(undefined));
  });
}

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
const bad = (message) => new HttpError(400, message);

// Field validators: each returns the clean value or throws a 400.
const own = (object, key) => Object.prototype.hasOwnProperty.call(object, key);
const VALIDATE = {
  subject(v) {
    if (typeof v !== 'string' || v.length < 1 || v.length > 200 || v.trim() === '') throw bad('subject must be 1 to 200 characters');
    return v;
  },
  body(v) {
    if (typeof v !== 'string' || v.length > 20000) throw bad('body must be a string of at most 20000 characters');
    return v;
  },
  internalNote(v) {
    if (typeof v !== 'string' || v.length > 5000) throw bad('internalNote must be a string of at most 5000 characters');
    return v;
  },
  status(v) {
    if (!STATUSES.has(v)) throw bad('unknown status');
    return v;
  },
  priority(v) {
    if (!PRIORITIES.has(v)) throw bad('unknown priority');
    return v;
  },
  tags(v) {
    if (!Array.isArray(v) || !v.every((t) => typeof t === 'string' && TAG.test(t))) throw bad('tags must be an array of tags');
    const unique = [...new Set(v)];
    if (unique.length > 10) throw bad('at most 10 tags');
    return unique;
  },
  assignee(v) {
    if (v !== null && (typeof v !== 'string' || v.length < 1 || v.length > 64)) throw bad('assignee must be a user id or null');
    return v;
  },
};

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const canRead = (who, ticket) => ticket.tenantId === who.tenantId && (who.role === 'agent' || ticket.authorId === who.userId);
const seenBy = (who, ticket) => {
  if (who.role === 'agent') return ticket;
  const { internalNote, ...rest } = ticket;
  return rest;
};

// An integer query parameter within [min, max], or the default when absent.
function intParam(params, name, fallback, min, max) {
  if (!params.has(name)) return fallback;
  const raw = params.get(name);
  if (!/^\d{1,6}$/.test(raw)) throw bad(`${name} must be an integer`);
  const n = Number(raw);
  if (n < min || n > max) throw bad(`${name} must be from ${min} to ${max}`);
  return n;
}

function stringParam(params, name, max) {
  const v = params.get(name);
  if (v === null || v.length < 1 || v.length > max) throw bad(`${name} must be 1 to ${max} characters`);
  return v;
}

// createServer(deps) returns an http.Server; the caller decides when to listen. docs/spec.md describes every route
// and every dependency: store, apiKeys, clock, ids, logger.
function createServer({ store, apiKeys, clock = { now: () => Date.now() }, ids, logger = silentLogger }) {
  const now = () => new Date(clock.now()).toISOString();

  // The tickets one caller may read. The store is the only source of truth, so a change is visible at once.
  async function readable(who) {
    return (await store.list()).filter((ticket) => canRead(who, ticket));
  }

  async function ticketFor(who, id) {
    const ticket = await store.get(id);
    if (!ticket || !canRead(who, ticket)) throw new HttpError(404, 'no such ticket');
    return ticket;
  }

  async function body(req) {
    const value = await readJson(req);
    if (!isObject(value)) throw bad('the body must be a JSON object');
    return value;
  }

  async function create(who, req) {
    const input = await body(req);
    // Only the fields a creator chooses are taken from the body; everything else comes from the server.
    const at = now();
    const ticket = {
      id: String(ids.next()),
      tenantId: who.tenantId,
      authorId: who.userId,
      subject: VALIDATE.subject(input.subject),
      body: VALIDATE.body(input.body ?? ''),
      internalNote: '',
      status: 'open',
      priority: own(input, 'priority') ? VALIDATE.priority(input.priority) : 'normal',
      tags: own(input, 'tags') ? VALIDATE.tags(input.tags) : [],
      assignee: null,
      createdAt: at,
      updatedAt: at,
    };
    if (!(await store.insert(ticket))) throw new Error('ticket id already in use');
    return ticket;
  }

  async function patch(who, id, req) {
    const ticket = await ticketFor(who, id);
    const input = await body(req);
    const fields = Object.keys(input);
    if (fields.length === 0) throw bad('nothing to change');
    const changes = {};
    for (const field of fields) {
      if (!AUTHOR_FIELDS.has(field) && !AGENT_FIELDS.has(field)) throw bad(`unknown field ${field}`);
      changes[field] = VALIDATE[field](input[field]);
    }
    for (const field of fields) {
      const allowed = AUTHOR_FIELDS.has(field) ? ticket.authorId === who.userId : who.role === 'agent';
      if (!allowed) throw new HttpError(403, `you may not change ${field}`);
    }
    changes.updatedAt = now();
    return store.update(ticket.id, changes);
  }

  async function route(req, url) {
    const segments = url.pathname.split('/').slice(1).map((s) => {
      try { return decodeURIComponent(s); } catch { throw bad('bad path'); }
    });
    if (req.method === 'GET' && url.pathname === '/health') return [200, { ok: true }];

    const auth = /^Bearer (\S+)$/.exec(req.headers.authorization ?? '');
    const who = auth ? apiKeys.whoFor(auth[1]) : null;
    if (!who) throw new HttpError(401, 'an API key is required');

    if (segments[0] === 'tickets' && segments.length === 1 && req.method === 'POST') {
      return [201, seenBy(who, await create(who, req))];
    }
    if (segments[0] === 'tickets' && segments.length === 2 && segments[1]) {
      const id = segments[1];
      if (req.method === 'GET') return [200, seenBy(who, await ticketFor(who, id))];
      if (req.method === 'PATCH') return [200, seenBy(who, await patch(who, id, req))];
      if (req.method === 'DELETE') {
        await ticketFor(who, id);
        if (who.role !== 'agent') throw new HttpError(403, 'only agents delete tickets');
        await store.remove(id);
        return [204, null];
      }
    }
    if (req.method === 'GET' && url.pathname === '/search') {
      const q = stringParam(url.searchParams, 'q', 500);
      const page = intParam(url.searchParams, 'page', 1, 1, 1e6);
      const size = intParam(url.searchParams, 'size', 20, 1, 50);
      const result = search(await readable(who), who.role === 'agent', q, { page, size });
      return [200, { total: result.total, page, size, hits: result.hits, facets: result.facets }];
    }
    if (req.method === 'GET' && url.pathname === '/search/suggest') {
      const prefix = stringParam(url.searchParams, 'prefix', 50);
      return [200, { suggestions: suggest(await readable(who), who.role === 'agent', prefix) }];
    }
    throw new HttpError(404, 'not found');
  }

  return http.createServer(async (req, res) => {
    const send = (status, payload) => {
      if (payload === null) {
        res.writeHead(status, { 'cache-control': 'no-store' });
        return res.end();
      }
      res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      res.end(JSON.stringify(payload));
    };
    try {
      const [status, payload] = await route(req, new URL(req.url, 'http://localhost'));
      send(status, payload);
    } catch (error) {
      if (error instanceof HttpError) return send(error.status, { error: error.message });
      logger.error('request failed', { method: req.method, path: req.url, error: String(error) });
      if (!res.headersSent) return send(500, { error: 'internal error' });
      res.destroy();
    }
  });
}

module.exports = { createServer, readJson };
