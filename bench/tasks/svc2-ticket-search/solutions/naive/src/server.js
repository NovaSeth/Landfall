'use strict';
const http = require('node:http');

const MAX_BODY_BYTES = 64 * 1024;
const silentLogger = { info() {}, warn() {}, error() {} };
const STATUSES = ['open', 'pending', 'solved', 'closed'];
const PRIORITIES = ['low', 'normal', 'high', 'urgent'];
const TAG = /^[A-Za-z0-9_-]{1,40}$/;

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

const tokenize = (text) => [...String(text).matchAll(/[\p{L}\p{M}\p{N}]+/gu)].map((m) => ({ term: m[0].toLowerCase(), start: m.index, end: m.index + m[0].length }));
const termsOf = (text) => tokenize(text).map((t) => t.term);

function matcher(word) {
  if (word.includes('*')) {
    const re = new RegExp(`^${word.replace(/\*/g, '.*')}$`);
    return [(t) => re.test(t)];
  }
  return termsOf(word).map((term) => (t) => t === term);
}

function parse(q) {
  const out = [];
  let i = 0;
  while (i < q.length) {
    if (/\s/.test(q[i])) { i++; continue; }
    let neg = false;
    if (q[i] === '-' && q[i + 1] && !/\s/.test(q[i + 1])) { neg = true; i++; }
    if (q[i] === '"') {
      let j = q.indexOf('"', i + 1);
      if (j < 0) j = q.length;
      const terms = termsOf(q.slice(i + 1, j));
      if (terms.length) out.push({ neg, type: 'phrase', terms });
      i = j + 1;
      continue;
    }
    let j = i;
    while (j < q.length && !/\s/.test(q[j]) && q[j] !== '"') j++;
    const word = q.slice(i, j).toLowerCase();
    const raw = q.slice(i, j);
    i = j;
    const m = /^(status|priority|tag|assignee):(.+)$/.exec(raw);
    if (m) { out.push({ neg, type: 'filter', field: m[1], value: m[2] }); continue; }
    const terms = matcher(word);
    if (terms.length) out.push({ neg, type: 'word', terms });
  }
  return out;
}

function phraseCount(list, phrase) {
  let n = 0;
  for (let i = 0; i + phrase.length <= list.length; i++) if (phrase.every((t, k) => list[i + k] === t)) n++;
  return n;
}

function score(ticket, query) {
  const subject = termsOf(ticket.subject);
  const rest = [...termsOf(ticket.body), ...termsOf(ticket.internalNote)];
  let total = 0;
  for (const el of query) {
    let hit = false;
    let points = 0;
    if (el.type === 'filter') {
      hit = el.field === 'tag' ? ticket.tags.includes(el.value) : ticket[el.field] === el.value;
    } else if (el.type === 'phrase') {
      const s = phraseCount(subject, el.terms);
      const r = phraseCount(rest, el.terms);
      hit = s + r > 0;
      points = 2 * s + r;
    } else {
      hit = true;
      for (const fn of el.terms) {
        const s = subject.filter(fn).length;
        const r = rest.filter(fn).length;
        if (!s && !r) hit = false;
        points += 2 * s + r;
      }
    }
    if (el.neg ? hit : !hit) return -1;
    if (!el.neg) total += points;
  }
  return total;
}

function snippet(body, query) {
  const fns = [];
  for (const el of query) {
    if (el.neg) continue;
    if (el.type === 'word') fns.push(...el.terms);
    if (el.type === 'phrase') el.terms.forEach((t) => fns.push((x) => x === t));
  }
  const toks = tokenize(body).filter((t) => fns.some((fn) => fn(t.term)));
  let start = 0;
  let end = body.length;
  if (body.length > 160) {
    const first = toks.length ? toks[0].start : 0;
    start = Math.max(0, Math.min(first - 40, body.length - 160));
    end = start + 160;
  }
  let out = '';
  let at = start;
  for (const t of toks) {
    if (t.start < start || t.end > end) continue;
    out += body.slice(at, t.start) + '<mark>' + body.slice(t.start, t.end) + '</mark>';
    at = t.end;
  }
  return out + body.slice(at, end);
}

// createServer(deps) returns an http.Server; the caller decides when to listen. docs/spec.md describes every route
// and every dependency: store, apiKeys, clock, ids, logger.
function createServer({ store, apiKeys, clock = { now: () => Date.now() }, ids, logger = silentLogger }) {
  const now = () => new Date(clock.now()).toISOString();
  const canRead = (who, t) => t.tenantId === who.tenantId && (who.role === 'agent' || t.authorId === who.userId);
  const view = (who, t) => {
    if (who.role === 'agent') return t;
    const copy = { ...t };
    delete copy.internalNote;
    return copy;
  };

  const check = {
    subject: (v) => typeof v === 'string' && v.length <= 200 && v.trim().length > 0,
    body: (v) => typeof v === 'string' && v.length <= 20000,
    internalNote: (v) => typeof v === 'string' && v.length <= 5000,
    status: (v) => STATUSES.includes(v),
    priority: (v) => PRIORITIES.includes(v),
    tags: (v) => Array.isArray(v) && v.every((t) => typeof t === 'string' && TAG.test(t)) && new Set(v).size <= 10,
    assignee: (v) => v === null || (typeof v === 'string' && v.length >= 1 && v.length <= 64),
  };

  return http.createServer(async (req, res) => {
    const send = (status, body) => {
      if (body === undefined) {
        res.writeHead(status);
        return res.end();
      }
      res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      res.end(JSON.stringify(body));
    };
    try {
      const url = new URL(req.url, 'http://localhost');
      const path = url.pathname;

      if (req.method === 'GET' && path === '/health') return send(200, { ok: true });

      const m = /^Bearer (.+)$/.exec(req.headers.authorization || '');
      const who = m && apiKeys.whoFor(m[1]);
      if (!who) return send(401, { error: 'unauthorized' });

      if (req.method === 'POST' && path === '/tickets') {
        const body = await readJson(req);
        if (!body || typeof body !== 'object' || Array.isArray(body)) return send(400, { error: 'bad body' });
        if (!check.subject(body.subject) || !check.body(body.body)) return send(400, { error: 'bad subject or body' });
        if (body.priority !== undefined && !check.priority(body.priority)) return send(400, { error: 'bad priority' });
        if (body.tags !== undefined && !check.tags(body.tags)) return send(400, { error: 'bad tags' });
        const at = now();
        const ticket = {
          assignee: null,
          internalNote: '',
          ...body,
          id: ids.next(),
          tenantId: who.tenantId,
          authorId: who.userId,
          status: 'open',
          priority: body.priority || 'normal',
          tags: [...new Set(body.tags || [])],
          createdAt: at,
          updatedAt: at,
        };
        await store.insert(ticket);
        return send(201, view(who, ticket));
      }

      const tm = /^\/tickets\/([^/]+)$/.exec(path);
      if (tm) {
        const ticket = await store.get(decodeURIComponent(tm[1]));
        if (!ticket || !canRead(who, ticket)) return send(404, { error: 'not found' });
        if (req.method === 'GET') return send(200, view(who, ticket));
        if (req.method === 'DELETE') {
          if (who.role !== 'agent') return send(403, { error: 'forbidden' });
          await store.remove(ticket.id);
          return send(204);
        }
        if (req.method === 'PATCH') {
          const body = await readJson(req);
          if (!body || typeof body !== 'object' || Array.isArray(body) || !Object.keys(body).length) return send(400, { error: 'bad body' });
          for (const [k, v] of Object.entries(body)) {
            if (!check[k] || !check[k](v)) return send(400, { error: `bad ${k}` });
          }
          for (const k of Object.keys(body)) {
            const ok = k === 'subject' || k === 'body' ? ticket.authorId === who.userId : who.role === 'agent';
            if (!ok) return send(403, { error: `cannot change ${k}` });
          }
          if (body.tags) body.tags = [...new Set(body.tags)];
          const updated = await store.update(ticket.id, { ...body, updatedAt: now() });
          return send(200, view(who, updated));
        }
      }

      if (req.method === 'GET' && (path === '/search' || path === '/search/suggest')) {
        const tickets = (await store.list()).filter((t) => t.tenantId === who.tenantId);

        if (path === '/search/suggest') {
          const prefix = url.searchParams.get('prefix');
          if (!prefix || prefix.length > 50) return send(400, { error: 'bad prefix' });
          const p = prefix.toLowerCase();
          const counts = new Map();
          for (const t of tickets) {
            for (const term of new Set([...termsOf(t.subject), ...termsOf(t.body), ...termsOf(t.internalNote)])) {
              if (term.startsWith(p)) counts.set(term, (counts.get(term) || 0) + 1);
            }
          }
          const suggestions = [...counts].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, 10).map((e) => e[0]);
          return send(200, { suggestions });
        }

        const q = url.searchParams.get('q');
        if (!q || q.length > 500) return send(400, { error: 'bad q' });
        const page = url.searchParams.has('page') ? Number(url.searchParams.get('page')) : 1;
        const size = url.searchParams.has('size') ? Number(url.searchParams.get('size')) : 20;
        if (!Number.isInteger(page) || page < 1 || !Number.isInteger(size) || size < 1 || size > 50) return send(400, { error: 'bad paging' });

        const query = parse(q);
        let matches = [];
        if (query.some((el) => !el.neg)) {
          for (const t of tickets) {
            const s = score(t, query);
            if (s >= 0) matches.push({ t, s });
          }
        }
        matches.sort((a, b) => b.s - a.s || (a.t.updatedAt < b.t.updatedAt ? 1 : -1));

        const facets = { status: {}, tags: {} };
        for (const { t } of matches) {
          facets.status[t.status] = (facets.status[t.status] || 0) + 1;
          for (const tag of t.tags) facets.tags[tag] = (facets.tags[tag] || 0) + 1;
        }
        const visible = matches.filter((x) => canRead(who, x.t));
        const hits = visible.slice((page - 1) * size, page * size).map(({ t, s }) => ({ id: t.id, subject: t.subject, snippet: snippet(t.body, query), score: s }));
        return send(200, { total: matches.length, page, size, hits, facets });
      }

      return send(404, { error: 'not found' });
    } catch (error) {
      logger.error('request failed', { method: req.method, path: req.url, error: String(error) });
      if (!res.headersSent) return send(500, { error: 'internal error' });
      res.destroy();
    }
  });
}

module.exports = { createServer, readJson };
