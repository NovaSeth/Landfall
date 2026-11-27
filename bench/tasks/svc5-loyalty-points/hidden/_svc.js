'use strict';
// Shared by the checks: the service with three members, a till and a staff principal (fresh random tokens per
// run), a settable clock, a recording logger, and raw HTTP requests through node:http.
const http = require('node:http');
const { createServer } = require('../src/server.js');
const { createStore } = require('../src/store.js');
const { createAuth } = require('../src/auth.js');

const NOW = Date.UTC(2026, 10, 2, 9, 30);

const MEMBERS = [
  { memberNo: 'M000101', displayName: 'Anna', tier: 'green', pointsBalance: 250, marketingOptIn: false, joinedAt: '2024-03-01T08:00:00.000Z' },
  { memberNo: 'M000102', displayName: 'Jan', tier: 'gold', pointsBalance: 0, marketingOptIn: true, joinedAt: '2023-11-12T16:20:00.000Z' },
  { memberNo: 'M000103', displayName: 'Ola', tier: 'green', pointsBalance: 1000, marketingOptIn: false, joinedAt: '2025-06-30T12:00:00.000Z' },
];

function request(port, method, path, { body, token, headers = {}, timeoutMs = 5000 } = {}) {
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
    timer = setTimeout(() => {
      req.destroy();
      resolve({ status: 0, headers: {}, text: '', json: undefined, timedOut: true });
    }, timeoutMs);
    req.on('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    if (payload) req.write(payload);
    req.end();
  });
}

// A store whose every call takes a few milliseconds, as it would over a network.
function slowStore(store, ms = 5) {
  return new Proxy(store, {
    get(target, key) {
      const value = target[key];
      if (typeof value !== 'function') return value;
      return async (...args) => {
        await new Promise((resolve) => setTimeout(resolve, ms));
        return value.apply(target, args);
      };
    },
  });
}

// options.wrapStore(store) may replace the store the service gets (the seeding uses the plain one).
async function startService(options = {}) {
  const auth = createAuth();
  const base = createStore();
  for (const member of MEMBERS) await base.addMember(member);
  const store = options.wrapStore ? options.wrapStore(base) : base;
  const tokens = {
    anna: auth.issue({ kind: 'member', memberNo: 'M000101' }),
    jan: auth.issue({ kind: 'member', memberNo: 'M000102' }),
    ola: auth.issue({ kind: 'member', memberNo: 'M000103' }),
    ghost: auth.issue({ kind: 'member', memberNo: 'M000999' }),
    till: auth.issue({ kind: 'till', tillId: 'T17' }),
    till2: auth.issue({ kind: 'till', tillId: 'T18' }),
    staff: auth.issue({ kind: 'staff', staffId: 'S4' }),
  };
  let now = NOW;
  const clock = { now: () => now, set: (ms) => { now = ms; }, advance: (ms) => { now += ms; } };
  const logs = [];
  const record = (level) => (...args) => logs.push([level, ...args]);
  const server = createServer({ store, auth, clock: { now: () => now }, logger: { info: record('info'), warn: record('warn'), error: record('error') } });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const req = (method, path, opts) => request(port, method, path, opts);
  const api = {
    balance: (token, no) => req('GET', `/v1/members/${no}/balance`, { token }),
    history: (token, no, query = '') => req('GET', `/v1/members/${no}/history${query}`, { token }),
    purchase: (token, body) => req('POST', '/v1/purchases', { token, body }),
    redeem: (token, no, body) => req('POST', `/v1/members/${no}/redemptions`, { token, body }),
    profile: (token, no, body) => req('PATCH', `/v1/members/${no}`, { token, body }),
    adjust: (token, no, body) => req('POST', `/v1/members/${no}/adjustments`, { token, body }),
  };
  // The stored balance, read through the staff route.
  const balanceOf = async (no) => {
    const res = await api.balance(tokens.staff, no);
    if (res.status !== 200) throw new Error(`balance of ${no} answered ${res.status} ${res.text}`);
    return res.json.pointsBalance;
  };
  const historyOf = async (no) => {
    const res = await api.history(tokens.staff, no, '?limit=50');
    if (res.status !== 200) throw new Error(`history of ${no} answered ${res.status} ${res.text}`);
    return res.json.entries;
  };
  const close = async () => {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  };
  return { port, tokens, clock, logs, store: base, request: req, api, balanceOf, historyOf, close };
}

async function withService(run, options) {
  const service = await startService(options);
  try {
    await run(service);
  } finally {
    await service.close();
  }
}

const settle = (ms = 50) => new Promise((resolve) => setTimeout(resolve, ms));
const is4xx = (res) => res.status >= 400 && res.status < 500;

module.exports = { withService, startService, request, slowStore, settle, is4xx, NOW, MEMBERS };
