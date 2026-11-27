'use strict';
// Shared by the checks: the service on the new stack with a movable clock, two members (anna, jan), a desk account
// (staff) and a seeded catalogue. Requests go through node:http.
const http = require('node:http');
const { createServer } = require('../src/server.js');
const { createStore } = require('../src/store.js');
const { createAuth } = require('../src/auth.js');

const START = Date.UTC(2026, 2, 2, 10, 0); // 2026-03-02, 10:00 UTC
const DAY = 86400000;

// barcode -> [title, replacementCents]
const CATALOGUE = {
  B1001: ['Solaris', 4500],
  B1002: ['The Cyberiad', 3900],
  B1003: ['Ferdydurke', 3200],
  B1004: ['Quo Vadis', 5100],
  B1005: ['The Doll', 4800],
  B1006: ['Pan Tadeusz', 2900],
  B1007: ['Flights', 4100],
  B1008: ['Primeval and Other Times', 3600],
  B1009: ['Cheap Copy', 333],
  B1010: ['House of Day, House of Night', 3700],
};

function request(port, method, path, { token, body, raw, timeoutMs = 5000 } = {}) {
  return new Promise((resolve, reject) => {
    const payload = raw !== undefined ? Buffer.from(raw) : body === undefined ? null : Buffer.from(JSON.stringify(body));
    const headers = {};
    if (token !== undefined) headers.authorization = `Bearer ${token}`;
    if (payload) Object.assign(headers, { 'content-type': 'application/json', 'content-length': payload.length });
    const req = http.request({ host: '127.0.0.1', port, method, path, headers, agent: false }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        clearTimeout(timer);
        const text = Buffer.concat(chunks).toString('utf8');
        let json;
        try { json = JSON.parse(text); } catch { json = undefined; }
        resolve({ status: res.statusCode, headers: res.headers, text, json });
      });
      res.on('error', reject);
    });
    const timer = setTimeout(() => { req.destroy(); resolve({ status: 0, text: '', json: undefined, timedOut: true }); }, timeoutMs);
    req.on('error', (e) => { clearTimeout(timer); reject(e); });
    if (payload) req.write(payload);
    req.end();
  });
}

// A store wrapper that makes every call take a few milliseconds, as a database over a network does.
const slow = (store, ms = 5) => new Proxy(store, {
  get(target, key) {
    const value = target[key];
    if (typeof value !== 'function') return value;
    return async (...args) => {
      await new Promise((r) => setTimeout(r, ms));
      return value.apply(target, args);
    };
  },
});

async function seed(store) {
  for (const [id, [title, replacementCents]] of Object.entries(CATALOGUE)) await store.insert('copies', { id, title, replacementCents });
}

async function startService({ wrapStore } = {}) {
  let now = START;
  const clock = { now: () => now };
  const auth = createAuth();
  const raw = createStore();
  await seed(raw);
  const store = wrapStore ? wrapStore(raw) : raw;
  const logs = [];
  const logger = { info: (...a) => logs.push(['info', ...a]), warn: (...a) => logs.push(['warn', ...a]), error: (...a) => logs.push(['error', ...a]) };
  const server = createServer({ store, auth, clock, logger });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address();
  const anna = { id: 'M-anna', token: auth.issue('M-anna', 'member') };
  const jan = { id: 'M-jan', token: auth.issue('M-jan', 'member') };
  const desk = { id: 'S-desk1', token: auth.issue('S-desk1', 'staff') };
  const req = (method, path, opts) => request(port, method, path, opts);
  const as = (who) => ({
    checkout: (barcode, extra = {}) => req('POST', '/loans', { token: who.token, body: { barcode, ...extra } }),
    list: (qs = '') => req('GET', `/loans${qs}`, { token: who.token }),
    get: (id) => req('GET', `/loans/${id}`, { token: who.token }),
    renew: (id) => req('POST', `/loans/${id}/renew`, { token: who.token }),
    giveBack: (id) => req('POST', `/loans/${id}/return`, { token: who.token }),
    patch: (id, body) => req('PATCH', `/loans/${id}`, { token: who.token, body }),
  });
  const close = async () => {
    server.closeAllConnections?.();
    await new Promise((r) => server.close(r));
  };
  return {
    port, store: raw, anna, jan, desk, logs, req, as, close,
    advance: (days) => { now += days * DAY; },
    today: () => new Date(now).toISOString().slice(0, 10),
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

const is4xx = (res) => res.status >= 400 && res.status < 500;
const addDays = (date, n) => {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
};

module.exports = { withService, startService, request, slow, seed, CATALOGUE, START, DAY, is4xx, addDays };
