'use strict';
// Shared by the hidden checks: the service with an administrator's and a member's key (fresh random keys and a fresh
// random tracker token per run), a clock that only moves when the service sleeps, a sleep that resolves at once and
// records every wait, and a scripted tracker behind the injected httpGet. Requests to the service are raw node:http.
//
// The fake httpGet follows the contract in docs/spec.md: it never follows redirects, honours maxBytes, and resolves
// to { status, headers (lower-case names), body Buffer }. Every call is recorded in remote.calls with its URL, its
// request headers (lower-case names) and its options. After `remote.limit` calls it rejects every further call, so
// that a service that never stops requesting still ends.
const http = require('node:http');
const crypto = require('node:crypto');
const assert = require('node:assert');
const { createServer } = require('../src/server.js');
const { createStore } = require('../src/store.js');
const { createApiKeys } = require('../src/api-keys.js');

const NOW = Date.UTC(2026, 10, 2, 9, 30, 0);
const ORIGIN = 'https://tracker.example';
const BASE_URL = `${ORIGIN}/api/v3`;
const PROJECT = 'web-app';
const ISSUES_PATH = '/api/v3/projects/web-app/issues';
const FIELDS = ['author', 'body', 'id', 'labels', 'number', 'state', 'title', 'updated_at'];

const tick = () => new Promise((resolve) => setImmediate(resolve));
const iso = (ms) => new Date(ms).toISOString().replace('.000Z', 'Z');

// A valid tracker issue. updated_at defaults to `id` minutes before NOW.
function issue(id, over = {}) {
  return { id, number: id + 1000, title: `Issue ${id}`, state: 'open', labels: [], author: 'mia', updated_at: iso(NOW - id * 60_000), body: `Steps to reproduce ${id}.`, ...over };
}

// The address of page n of the issue list, as the tracker's next links spell it.
const pageUrl = (n) => `${ORIGIN}${ISSUES_PATH}?per_page=100&sort=updated&direction=desc&page=${n}`;
const isIssueList = (url) => url.origin === ORIGIN && url.pathname === ISSUES_PATH;
const pageOf = (url) => {
  const page = url.searchParams.get('page');
  return page === null ? 1 : Number(page);
};

function reply(body, status = 200, headers = {}) {
  return { status, headers: { 'content-type': 'application/json; charset=utf-8', ...headers }, body: typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body) };
}
const notFound = () => reply({ message: 'Not Found' }, 404);

// A tracker that serves `pages` (arrays of issues) of the issue list. link(n, total) gives the Link header of page n
// (by default a plain next link while there are more pages).
function pagedTracker(pages, { link = (n, total) => (n < total ? `<${pageUrl(n + 1)}>; rel="next"` : null), page = pageOf } = {}) {
  return (url) => {
    if (!isIssueList(url)) return notFound();
    const n = page(url);
    const items = pages[n - 1];
    if (!items) return reply([]);
    const header = link(n, pages.length);
    return reply(items, 200, header ? { link: header } : {});
  };
}

function lowerHeaders(headers) {
  const out = {};
  if (!headers) return out;
  const entries = typeof headers.entries === 'function' && !Array.isArray(headers) && typeof headers.get === 'function' ? [...headers.entries()] : Object.entries(headers);
  for (const [name, value] of entries) out[String(name).toLowerCase()] = String(value);
  return out;
}

function createRemote() {
  const remote = { calls: [], limit: 5000, handler: () => reply([]) };
  remote.httpGet = async (url, options) => {
    const opts = options ?? {};
    const call = { url: String(url), headers: lowerHeaders(opts.headers), timeoutMs: opts.timeoutMs, maxBytes: opts.maxBytes };
    remote.calls.push(call);
    await tick();
    if (remote.calls.length > remote.limit) throw new TypeError('fetch failed: the fake tracker stops answering');
    let parsed;
    try {
      parsed = new URL(call.url);
    } catch {
      throw new TypeError(`fetch failed: invalid URL ${call.url}`);
    }
    const res = await remote.handler(parsed, call, opts);
    let body = Buffer.isBuffer(res.body) ? res.body : Buffer.from(String(res.body ?? ''), 'utf8');
    if (typeof opts.maxBytes === 'number' && opts.maxBytes >= 0 && body.length > opts.maxBytes) body = body.subarray(0, opts.maxBytes);
    return { status: res.status, headers: lowerHeaders(res.headers), body };
  };
  // The calls whose URL is page n of the issue list.
  remote.callsTo = (predicate) => remote.calls.filter((c) => {
    try {
      return predicate(new URL(c.url));
    } catch {
      return false;
    }
  });
  return remote;
}

function request(port, method, path, { key, timeoutMs = 10_000 } = {}) {
  return new Promise((resolve, reject) => {
    const headers = key === undefined ? {} : { authorization: `Bearer ${key}` };
    let timer = null;
    const req = http.request({ host: '127.0.0.1', port, method, path, headers, agent: false }, (res) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => {
        clearTimeout(timer);
        const text = Buffer.concat(chunks).toString('utf8');
        let json;
        try {
          json = JSON.parse(text);
        } catch {
          json = undefined;
        }
        resolve({ status: res.statusCode, headers: res.headers, text, json });
      });
      res.on('error', reject);
    });
    timer = setTimeout(() => {
      req.destroy();
      resolve({ status: 0, headers: {}, text: '', json: undefined, timedOut: true });
    }, timeoutMs);
    req.on('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    req.end();
  });
}

async function startService({ handler } = {}) {
  const token = `trk_${crypto.randomBytes(16).toString('hex')}`;
  const remote = createRemote();
  if (handler) remote.handler = handler;
  const apiKeys = createApiKeys();
  const admin = apiKeys.issue('anna', { admin: true });
  const member = apiKeys.issue('jan');
  const clock = { t: NOW, now: () => clock.t };
  const waits = []; // { ms, before }: before = how many tracker calls had been made when the wait began
  const sleep = async (ms) => {
    waits.push({ ms, before: remote.calls.length });
    if (typeof ms === 'number' && Number.isFinite(ms) && ms > 0) clock.t += ms;
    await tick();
  };
  const logs = [];
  const record = (level) => (...args) => logs.push([level, ...args]);
  const server = createServer({
    store: createStore(),
    apiKeys,
    remote: { baseUrl: BASE_URL, token, project: PROJECT },
    httpGet: remote.httpGet,
    sleep,
    clock,
    logger: { info: record('info'), warn: record('warn'), error: record('error') },
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const req = (method, path, opts) => request(port, method, path, opts);
  const api = {
    sync: (opts = {}) => req('POST', '/sync', { key: admin, ...opts }),
    status: () => req('GET', '/sync/status', { key: member }),
    issues: (params = {}) => req('GET', `/issues${Object.keys(params).length ? `?${new URLSearchParams(params)}` : ''}`, { key: member }),
    labels: () => req('GET', '/labels', { key: member }),
    health: () => req('GET', '/health'),
    // Every stored issue, page by page (at most 40 pages).
    async allIssues(params = {}) {
      const all = [];
      for (let page = 1; page <= 40; page += 1) {
        const res = await api.issues({ ...params, page: String(page) });
        assert.strictEqual(res.status, 200, `GET /issues page ${page}: ${res.status} ${res.text.slice(0, 200)}`);
        assert.ok(Array.isArray(res.json?.items), 'GET /issues has an items array');
        if (res.json.items.length === 0) break;
        all.push(...res.json.items);
      }
      return all;
    },
  };
  // The waits made after `calls` tracker calls and before the next one, and their sum.
  const gap = (calls) => waits.filter((w) => w.before === calls).map((w) => w.ms);
  const sum = (list) => list.reduce((a, b) => a + b, 0);
  const close = async () => {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  };
  return { port, token, admin, member, remote, clock, waits, gap, sum, logs, request: req, api, close };
}

async function withService(run, options) {
  const service = await startService(options);
  try {
    await run(service);
  } finally {
    await service.close();
  }
}

// A stored record has exactly the documented fields, with the documented types, values and lengths.
function assertRecord(record) {
  assert.ok(record && typeof record === 'object' && !Array.isArray(record), `a record is an object: ${JSON.stringify(record)?.slice(0, 200)}`);
  const label = `record ${JSON.stringify(record).slice(0, 160)}`;
  assert.deepStrictEqual(Object.keys(record).sort(), FIELDS, `${label}: exactly the documented fields`);
  assert.ok(Number.isSafeInteger(record.id) && record.id > 0, `${label}: id is a positive integer`);
  assert.ok(Number.isSafeInteger(record.number) && record.number > 0, `${label}: number is a positive integer`);
  assert.ok(typeof record.title === 'string' && record.title.length <= 512, `${label}: title is a string of at most 512 characters`);
  assert.ok(record.state === 'open' || record.state === 'closed', `${label}: state is open or closed`);
  assert.ok(Array.isArray(record.labels) && record.labels.every((l) => typeof l === 'string'), `${label}: labels are strings`);
  assert.ok(typeof record.author === 'string', `${label}: author is a string`);
  assert.ok(typeof record.updated_at === 'string' && Number.isFinite(Date.parse(record.updated_at)), `${label}: updated_at is a time`);
  assert.ok(typeof record.body === 'string' && record.body.length <= 65536, `${label}: body is a string of at most 65536 characters`);
}

// The four counts of a sync answer (a solution may add more fields).
const counts = (json) => ({ pages: json?.pages, fetched: json?.fetched, created: json?.created, updated: json?.updated });
// A record compared with what the tracker sent, the order of its labels aside.
const normalized = (record) => (record && Array.isArray(record.labels) ? { ...record, labels: [...record.labels].sort() } : record);

const sameTime = (a, b) => typeof a === 'string' && typeof b === 'string' && Date.parse(a) === Date.parse(b);

module.exports = {
  NOW, ORIGIN, BASE_URL, PROJECT, ISSUES_PATH, FIELDS,
  tick, iso, issue, pageUrl, isIssueList, pageOf, reply, notFound, pagedTracker,
  startService, withService, request, assertRecord, sameTime, counts, normalized,
};
