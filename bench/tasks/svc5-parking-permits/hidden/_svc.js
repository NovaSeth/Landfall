'use strict';
// Shared by the checks: the permits service with a movable clock, a clerk and an officer token, a recording logger
// and a store whose writes are recorded. Requests go through node:http.
const http = require('node:http');
const { createServer } = require('../src/server.js');
const { createStore } = require('../src/store.js');
const { createAuth } = require('../src/auth.js');

const START = Date.UTC(2026, 2, 2, 9, 0); // 2026-03-02
const DAY = 86400000;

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

// Records every document and change written to the store.
function recording(store, writes) {
  return new Proxy(store, {
    get(target, key) {
      const value = target[key];
      if (typeof value !== 'function') return value;
      if (key === 'insert') return (collection, doc) => { writes.push(structuredClone(doc)); return value.call(target, collection, doc); };
      if (key === 'update') return (collection, id, changes, opts) => { writes.push(structuredClone(changes)); return value.call(target, collection, id, changes, opts); };
      return value.bind(target);
    },
  });
}

async function startService({ wrapStore } = {}) {
  let now = START;
  const clock = { now: () => now };
  const auth = createAuth();
  const writes = [];
  let store = recording(createStore(), writes);
  if (wrapStore) store = wrapStore(store);
  const logs = [];
  const logger = { info: (...a) => logs.push(['info', ...a]), warn: (...a) => logs.push(['warn', ...a]), error: (...a) => logs.push(['error', ...a]) };
  const server = createServer({ store, auth, clock, logger });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address();
  const clerk = auth.issue('C-ewa', 'clerk');
  const officer = auth.issue('O-marek', 'officer');
  const req = (method, path, opts) => request(port, method, path, opts);
  const api = {
    issue: (body, token = clerk) => req('POST', '/permits', { token, body }),
    get: (no, token = clerk) => req('GET', `/permits/${no}`, { token }),
    cancel: (no, token = clerk) => req('DELETE', `/permits/${no}`, { token }),
    renew: (body) => req('POST', '/kiosk/renewals', { body }),
    check: (body, token = officer) => req('POST', '/officer/checks', { token, body }),
    list: (zone, token = officer) => req('GET', `/officer/permits${zone === undefined ? '' : `?zone=${zone}`}`, { token }),
  };
  const close = async () => {
    server.closeAllConnections?.();
    await new Promise((r) => server.close(r));
  };
  return { port, clerk, officer, logs, writes, req, api, close, advance: (days) => { now += days * DAY; }, today: () => new Date(now).toISOString().slice(0, 10) };
}

async function withService(run, options) {
  const service = await startService(options);
  try {
    await run(service);
  } finally {
    await service.close();
  }
}

const is2xx = (res) => res.status >= 200 && res.status < 300;
const is4xx = (res) => res.status >= 400 && res.status < 500;
const err = (res) => [res.status, res.json && res.json.error];
// true when `pin` appears in text as a value of its own: not inside a longer run of letters, digits or base64 characters
const containsPin = (text, pin) => new RegExp(`(?:^|[^A-Za-z0-9+/=_-])${pin}(?:$|[^A-Za-z0-9+/=_-])`).test(text);
const settle = (ms = 200) => new Promise((r) => setTimeout(r, ms));

module.exports = { withService, startService, request, slow, START, DAY, is2xx, is4xx, err, containsPin, settle };
