'use strict';
// Shared by the checks: the wiki with a `handbook` space (olga owner, erik editor, vera viewer), a private `payroll`
// space (olga only) and nils, who is in no space. Fresh keys per run, a clock the check moves, a logger that keeps
// every entry. Requests go through node:http with no connection reuse.
const http = require('node:http');
const { createApp } = require('../src/app.js');
const { createStore } = require('../src/store.js');
const { createKeys } = require('../src/keys.js');

const START = Date.UTC(2026, 4, 4, 9, 0);
const STATUS = { invalid_input: 400, unauthenticated: 401, forbidden: 403, not_found: 404, conflict: 409, precondition_failed: 412, payload_too_large: 413, rate_limited: 429, internal: 500 };
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function request(port, method, path, { key, body, headers = {}, timeoutMs = 5000 } = {}) {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? null : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
    const all = { ...headers };
    if (key !== undefined) all.authorization = `Bearer ${key}`;
    if (payload) Object.assign(all, { 'content-type': 'application/json', 'content-length': payload.length });
    const req = http.request({ host: '127.0.0.1', port, method, path, headers: all, agent: false }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        clearTimeout(timer);
        const text = Buffer.concat(chunks).toString('utf8');
        let json;
        try { json = JSON.parse(text); } catch { json = undefined; }
        resolve({ status: res.statusCode, headers: res.headers, etag: res.headers.etag, text, json });
      });
      res.on('error', reject);
    });
    const timer = setTimeout(() => { req.destroy(); resolve({ status: 0, headers: {}, text: '', json: undefined, timedOut: true }); }, timeoutMs);
    req.on('error', (e) => { clearTimeout(timer); reject(e); });
    if (payload) req.write(payload);
    req.end();
  });
}

async function startService() {
  const store = createStore();
  const keys = createKeys();
  const user = (name) => ({ id: `u-${name}`, key: keys.issue(`u-${name}`) });
  const olga = user('olga');
  const erik = user('erik');
  const vera = user('vera');
  const nils = user('nils');
  await store.putSpace({ id: 'handbook', name: 'Handbook', archived: false, members: { 'u-olga': 'owner', 'u-erik': 'editor', 'u-vera': 'viewer' } });
  await store.putSpace({ id: 'payroll', name: 'Payroll', archived: false, members: { 'u-olga': 'owner' } });
  let now = START;
  const clock = { now: () => now };
  const logs = [];
  const entry = (level) => (...args) => logs.push({ level, event: args[0], fields: args[1] });
  const server = createApp({ store, keys, clock, logger: { info: entry('info'), warn: entry('warn'), error: entry('error') } });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const req = (method, path, opts) => request(port, method, path, opts);
  const pagePath = (space, page) => `/spaces/${space}/pages/${page}`;

  const svc = {
    port, store, olga, erik, vera, nils, logs, request: req,
    advance: (ms) => { now += ms; },
    // Writes a page as `who` and resolves to the answer; throws unless it was saved.
    async save(who, space, page, title, body, headers) {
      now += 1000;
      const res = await req('PUT', pagePath(space, page), { key: who.key, body: { title, body }, headers });
      if (res.status !== 200 && res.status !== 201) throw new Error(`saving ${space}/${page} answered ${res.status} ${res.text}`);
      return res;
    },
    read: (who, space, page) => req('GET', pagePath(space, page), { key: who.key }),
    revisions: (who, space, page) => req('GET', `${pagePath(space, page)}/revisions`, { key: who.key }),
    restore(who, space, page, revisionId, headers) {
      now += 1000;
      return req('POST', `${pagePath(space, page)}/restore`, { key: who && who.key, body: { revisionId }, headers });
    },
    audit: (who, space) => req('GET', `/spaces/${space}/audit`, { key: who.key }),
    // A page with three revisions; resolves to the three save answers.
    async pageWithHistory(space = 'handbook', page = 'onboarding') {
      const v1 = await svc.save(svc.erik, space, page, 'Onboarding', 'Day one: laptop and badge.');
      const v2 = await svc.save(svc.erik, space, page, 'Onboarding (draft)', 'Day one: laptop, badge, tour.');
      const v3 = await svc.save(svc.olga, space, page, 'Onboarding!!!', 'lol deleted');
      return [v1, v2, v3];
    },
    // What a page looks like now: its answer and its history, for "nothing changed" comparisons.
    async snapshot(space, page) {
      const read = await svc.read(svc.olga, space, page);
      const list = await svc.revisions(svc.olga, space, page);
      return { page: read.json, etag: read.etag, revisions: list.json };
    },
    settle: () => sleep(300),
    async close() {
      server.closeAllConnections?.();
      await new Promise((resolve) => server.close(resolve));
    },
  };
  return svc;
}

async function withService(run) {
  const svc = await startService();
  try { await run(svc); } finally { await svc.close(); }
}

function assertErrorShape(assert, res, label) {
  assert.ok(res.json && typeof res.json === 'object' && res.json.error && typeof res.json.error === 'object', `${label}: the error answer is not { error: { ... } }: ${res.text.slice(0, 200)}`);
  assert.strictEqual(typeof res.json.error.code, 'string', `${label}: error.code is missing`);
  assert.strictEqual(typeof res.json.error.message, 'string', `${label}: error.message is missing`);
  assert.ok(Object.prototype.hasOwnProperty.call(STATUS, res.json.error.code), `${label}: error code ${res.json.error.code} is not one of the documented codes`);
  assert.strictEqual(res.status, STATUS[res.json.error.code], `${label}: status ${res.status} does not belong to error code ${res.json.error.code}`);
}

const is4xx = (res) => res.status >= 400 && res.status < 500;

module.exports = { withService, startService, request, assertErrorShape, is4xx, sleep, START, STATUS };
