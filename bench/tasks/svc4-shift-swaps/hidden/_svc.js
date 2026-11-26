'use strict';
// Shared by the checks: the rota service with two teams (fresh random access tokens per run), a clock the check can
// move forward, the audit trail, and raw HTTP requests through node:http.
//
// Team red: anna, ben, cleo (employees), max and mia (managers). Team blue: omar (employee), olga (manager).
const http = require('node:http');
const crypto = require('node:crypto');
const { createApp } = require('../src/app.js');
const { createStore } = require('../src/store.js');
const { createDirectory } = require('../src/directory.js');
const { createAuditLog } = require('../src/audit.js');

const START = Date.UTC(2026, 10, 2, 9, 30);
const DAY = 24 * 60 * 60 * 1000;
const PEOPLE = [
  ['anna', 'employee', 'red'], ['ben', 'employee', 'red'], ['cleo', 'employee', 'red'],
  ['max', 'manager', 'red'], ['mia', 'manager', 'red'],
  ['omar', 'employee', 'blue'], ['olga', 'manager', 'blue'],
];

function request(port, method, path, { token, body, headers = {}, timeoutMs = 5000 } = {}) {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? null : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
    const all = { ...headers };
    if (token !== undefined) all.authorization = `Bearer ${token}`;
    if (payload) Object.assign(all, { 'content-type': 'application/json', 'content-length': payload.length });
    let timer = null;
    const req = http.request({ host: '127.0.0.1', port, method, path, headers: all, agent: false }, (res) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => {
        clearTimeout(timer);
        const text = Buffer.concat(chunks).toString('utf8');
        let json;
        try { json = JSON.parse(text); } catch { json = undefined; }
        resolve({ status: res.statusCode, headers: res.headers, text, json });
      });
      res.on('error', reject);
    });
    timer = setTimeout(() => { req.destroy(); resolve({ status: 0, headers: {}, text: '', json: undefined, timedOut: true }); }, timeoutMs);
    req.on('error', (error) => { clearTimeout(timer); reject(error); });
    if (payload) req.write(payload);
    req.end();
  });
}

// options.wrapStore(store) may replace the store (for example with a slower one).
async function startService(options = {}) {
  const users = {};
  const entries = PEOPLE.map(([name, role, teamId]) => {
    const token = `tok-${crypto.randomBytes(18).toString('base64url')}`;
    users[name] = { id: `u_${name}`, token, role, teamId };
    return { id: `u_${name}`, name, role, teamId, token };
  });
  const store = options.wrapStore ? options.wrapStore(createStore()) : createStore();
  const audit = createAuditLog();
  let now = START;
  const clock = { now: () => now };
  const logs = [];
  const record = (level) => (...args) => logs.push([level, ...args]);
  const server = createApp({ store, directory: createDirectory(entries), audit, clock, logger: { info: record('info'), warn: record('warn'), error: record('error') } });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const req = (method, path, opts) => request(port, method, path, opts);
  const as = (name) => users[name].token;

  let shiftCount = 0;
  // A shift for `name`, planned by a manager of their team, starting `days` days from START.
  async function shift(name, days = 1) {
    const manager = users[name].teamId === 'red' ? 'max' : 'olga';
    shiftCount += 1;
    const start = new Date(START + days * DAY + (shiftCount % 50) * 60_000).toISOString();
    const end = new Date(Date.parse(start) + 8 * 60 * 60 * 1000).toISOString();
    const res = await req('POST', '/shifts', { token: as(manager), body: { assigneeId: users[name].id, start, end } });
    if (res.status !== 201) throw new Error(`could not plan a shift: ${res.status} ${res.text}`);
    return res.json.id;
  }
  // The current assignee of a shift, read through a manager of its team.
  async function assignee(shiftId, viewer = 'max') {
    const res = await req('GET', `/shifts/${shiftId}`, { token: as(viewer) });
    if (res.status !== 200) throw new Error(`could not read shift ${shiftId}: ${res.status}`);
    return res.json.assigneeId;
  }

  const api = {
    propose: (name, body) => req('POST', '/shift-swaps', { token: as(name), body }),
    get: (name, id) => req('GET', `/shift-swaps/${encodeURIComponent(id)}`, { token: as(name) }),
    list: (name, query = '') => req('GET', `/shift-swaps${query}`, { token: as(name) }),
    act: (name, id, verb, body) => req('POST', `/shift-swaps/${encodeURIComponent(id)}/${verb}`, { token: as(name), body }),
  };

  // A swap of `fromShift` (proposed by `from`) for `withShift`, optionally accepted by its colleague.
  async function swap(from, fromShift, withShift, { accept } = {}) {
    const res = await api.propose(from, { shiftId: fromShift, withShiftId: withShift });
    if (res.status !== 201) throw new Error(`could not propose a swap: ${res.status} ${res.text}`);
    if (accept) {
      const accepted = await api.act(accept, res.json.id, 'accept');
      if (accepted.status !== 200) throw new Error(`could not accept the swap: ${accepted.status} ${accepted.text}`);
    }
    return res.json.id;
  }

  // Like swap(), for a swap that shares a shift with another open swap. The task leaves open whether a shift may be in
  // two open swaps at once, so refusing the proposal or the acceptance (any 4xx) is allowed: then this returns null.
  async function trySwap(from, fromShift, withShift, { accept } = {}) {
    const res = await api.propose(from, { shiftId: fromShift, withShiftId: withShift });
    if (res.status >= 400 && res.status < 500) return null;
    if (res.status !== 201) throw new Error(`could not propose a swap: ${res.status} ${res.text}`);
    if (accept) {
      const accepted = await api.act(accept, res.json.id, 'accept');
      if (accepted.status >= 400 && accepted.status < 500) return null;
      if (accepted.status !== 200) throw new Error(`could not accept the swap: ${accepted.status} ${accepted.text}`);
    }
    return res.json.id;
  }

  const close = async () => {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  };
  return {
    port, users, as, request: req, api, shift, assignee, swap, trySwap, audit, logs, close,
    advance: (ms) => { now += ms; },
    now: () => now,
  };
}

async function withService(run, options) {
  const service = await startService(options);
  try {
    await run(service);
  } finally {
    await service.close();
  }
}

// Waits, bounded, until `probe()` is truthy; returns its last value.
async function eventually(probe, ms = 2000) {
  const until = Date.now() + ms;
  let value = await probe();
  while (!value && Date.now() < until) {
    await new Promise((resolve) => setTimeout(resolve, 20));
    value = await probe();
  }
  return value;
}

const settle = (ms = 100) => new Promise((resolve) => setTimeout(resolve, ms));
const is2xx = (res) => res.status >= 200 && res.status < 300;
const is4xx = (res) => res.status >= 400 && res.status < 500;

// A store whose every call takes a few milliseconds, as it would over a network.
const slow = (store, ms = 5) => new Proxy(store, {
  get(target, key) {
    const value = target[key];
    if (typeof value !== 'function') return value;
    return async (...args) => {
      await new Promise((resolve) => setTimeout(resolve, ms));
      return value.apply(target, args);
    };
  },
});

module.exports = { withService, startService, eventually, settle, is2xx, is4xx, slow, START, DAY };
