'use strict';
const http = require('node:http');
const { parseQuery } = require('./query.js');
const { checkSearch } = require('./guard.js');
const { CATEGORIES, STATION, canSee, defaultStations, search, toCsv, today, daysBetween } = require('./items.js');

const MAX_BODY_BYTES = 16 * 1024;
const silentLogger = { info() {}, warn() {}, error() {} };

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

// The filter a search query asks for (docs/spec.md, Searching). category, status and station may be repeated; an
// item matches any of their values. query is the parsed query that checkSearch has already accepted.
function filterFrom(query, user) {
  const categories = query.all('category');
  const statuses = query.all('status');
  const stations = query.all('station');
  const q = query.one('q');
  return {
    categories: categories.length ? categories : null,
    statuses: statuses.length ? statuses : ['held'],
    stations: stations.length ? stations : defaultStations(user),
    q: q === undefined || q === '' ? null : q.toLowerCase(),
  };
}

// The search a route asks for: the query parsed once, checked, and the filter built from the same parsed values.
function searchRequest(url, user, options) {
  const query = parseQuery(url.search);
  const problem = checkSearch(query, user, options);
  return problem ? { problem } : { query, filter: filterFrom(query, user) };
}

// createServer(deps) returns an http.Server; the caller decides when to listen. See docs/spec.md.
function createServer({ store, staff, clock = { now: () => Date.now() }, logger = silentLogger }) {
  const send = (res, status, body) => {
    res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    res.end(JSON.stringify(body));
  };
  const fail = (res, { status, error }) => send(res, status, { error });

  async function list(req, res, url, user) {
    const { problem, query, filter } = searchRequest(url, user, { paging: true });
    if (problem) return fail(res, problem);
    const found = search(await store.all(), filter);
    const limit = query.one('limit') === undefined ? 50 : Number(query.one('limit'));
    const offset = query.one('offset') === undefined ? 0 : Number(query.one('offset'));
    send(res, 200, { items: found.slice(offset, offset + limit), total: found.length });
  }

  async function exportCsv(req, res, url, user) {
    const { problem, filter } = searchRequest(url, user);
    if (problem) return fail(res, problem);
    const found = search(await store.all(), filter);
    res.writeHead(200, { 'content-type': 'text/csv; charset=utf-8', 'cache-control': 'no-store', 'content-disposition': 'attachment; filename="lost-property.csv"' });
    res.end(toCsv(found));
  }

  async function dispose(req, res, url, user) {
    req.resume();
    const { problem, query, filter: asked } = searchRequest(url, user, { retention: true });
    if (problem) return fail(res, problem);
    const olderThan = Number(query.one('olderThan'));
    const now = today(clock);
    const filter = { ...asked, statuses: ['held'], q: null };
    const due = search(await store.all(), filter).filter((item) => daysBetween(item.foundAt, now) >= olderThan);
    for (const item of due) await store.update(item.id, { status: 'disposed' });
    logger.info('items disposed', { by: user.id, count: due.length });
    send(res, 200, { disposed: due.length, ids: due.map((item) => item.id) });
  }

  async function create(req, res, user) {
    const body = await readJson(req);
    if (!body || typeof body !== 'object' || Array.isArray(body)) return send(res, 400, { error: 'send a JSON object' });
    const { category, description, station } = body;
    if (!CATEGORIES.includes(category)) return send(res, 400, { error: 'unknown category' });
    if (typeof description !== 'string' || description.trim().length === 0 || description.length > 500) return send(res, 400, { error: 'description is 1 to 500 characters' });
    if (typeof station !== 'string' || !STATION.test(station)) return send(res, 400, { error: 'station is a three-letter code' });
    if (!canSee(user, station)) return send(res, 403, { error: 'you may not record items for this station' });
    const item = await store.insert({ category, description, station, foundAt: today(clock), status: 'held' });
    logger.info('item recorded', { id: item.id, by: user.id });
    send(res, 201, item);
  }

  async function visibleItem(id, user) {
    const item = await store.get(id);
    return item && canSee(user, item.station) ? item : null;
  }

  async function update(req, res, id, user) {
    const body = await readJson(req);
    const item = await visibleItem(id, user);
    if (!item) return send(res, 404, { error: 'no such item' });
    if (!body || typeof body !== 'object' || !['held', 'claimed'].includes(body.status)) return send(res, 400, { error: 'status is held or claimed' });
    if (item.status === 'disposed') return send(res, 409, { error: 'the item was disposed of' });
    send(res, 200, await store.update(id, { status: body.status }));
  }

  return http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://lost-property.invalid');
      const path = url.pathname;
      if (req.method === 'GET' && path === '/health') return send(res, 200, { ok: true });

      const auth = /^Bearer (\S+)$/.exec(req.headers.authorization ?? '');
      const user = auth ? staff.lookup(auth[1]) : null;
      if (!user) {
        req.resume();
        return send(res, 401, { error: 'sign in' });
      }

      if (req.method === 'GET' && path === '/items') return await list(req, res, url, user);
      if (req.method === 'GET' && path === '/items.csv') return await exportCsv(req, res, url, user);
      if (req.method === 'POST' && path === '/items/dispose') return await dispose(req, res, url, user);
      if (req.method === 'POST' && path === '/items') return await create(req, res, user);
      const one = /^\/items\/(LP-\d{6})$/.exec(path);
      if (one && req.method === 'GET') {
        const item = await visibleItem(one[1], user);
        return item ? send(res, 200, item) : send(res, 404, { error: 'no such item' });
      }
      if (one && req.method === 'PATCH') return await update(req, res, one[1], user);
      req.resume();
      send(res, 404, { error: 'not found' });
    } catch (error) {
      logger.error('request failed', { method: req.method, path: req.url, error: String(error) });
      if (!res.headersSent) return send(res, 500, { error: 'internal error' });
      res.destroy();
    }
  });
}

module.exports = { createServer };
