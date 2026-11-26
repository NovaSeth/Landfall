'use strict';
// Shared by the checks: the app with two organisations (fresh API keys per run), a clock the check can move, a
// recording audit trail and logger, and raw HTTP through node:http. Everything goes through the HTTP API and the
// dependencies that docs/conventions.md fixes, never through the module's own files.
const http = require('node:http');
const { createApp } = require('../src/app.js');
const { createStore } = require('../src/store.js');
const { createApiKeys } = require('../src/api-keys.js');

const NOW = Date.UTC(2026, 10, 2, 9, 30);
const iso = (ms) => new Date(ms).toISOString();

function request(port, method, path, { key, body, headers = {}, timeoutMs = 5000 } = {}) {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? null : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
    const all = { ...headers };
    if (key !== undefined) all.authorization = `Bearer ${key}`;
    if (payload) Object.assign(all, { 'content-type': 'application/json', 'content-length': payload.length });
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
    const timer = setTimeout(() => { req.destroy(); resolve({ status: 0, headers: {}, text: '', json: undefined, timedOut: true }); }, timeoutMs);
    req.on('error', (error) => { clearTimeout(timer); reject(error); });
    if (payload) req.write(payload);
    req.end();
  });
}

// A store whose every call takes a few milliseconds, as it would over a network.
const slowStore = (store, ms = 5) => new Proxy(store, {
  get(target, name) {
    const value = target[name];
    if (typeof value !== 'function') return value;
    return async (...args) => {
      await new Promise((resolve) => setTimeout(resolve, ms));
      return value.apply(target, args);
    };
  },
});

async function startApp({ slow = false } = {}) {
  const apiKeys = createApiKeys();
  const anna = { id: 'user-anna', org: 'org-a', key: apiKeys.issue({ userId: 'user-anna', orgId: 'org-a', role: 'accountant' }) };
  const vic = { id: 'user-vic', org: 'org-a', key: apiKeys.issue({ userId: 'user-vic', orgId: 'org-a', role: 'viewer' }) };
  const bob = { id: 'user-bob', org: 'org-b', key: apiKeys.issue({ userId: 'user-bob', orgId: 'org-b', role: 'accountant' }) };
  const store = slow ? slowStore(createStore()) : createStore();
  let now = NOW;
  const clock = { now: () => now };
  const events = [];
  const logs = [];
  const audit = { record: (event) => { events.push(structuredClone(event)); } };
  const record = (level) => (...args) => logs.push([level, ...args]);
  const server = createApp({ store, apiKeys, clock, audit, logger: { info: record('info'), warn: record('warn'), error: record('error') } });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const req = (method, path, opts) => request(port, method, path, opts);

  const api = {
    req,
    async invoice(user, { currency = 'EUR', unitAmount = '100.00', quantity = 1 } = {}) {
      const customer = await req('POST', '/customers', { key: user.key, body: { name: 'Acme Ltd', email: 'billing@acme.example' } });
      if (customer.status !== 201) throw new Error(`customer: ${customer.status} ${customer.text}`);
      const res = await req('POST', '/invoices', { key: user.key, body: { customerId: customer.json.id, currency, dueDate: '2026-12-01', lines: [{ description: 'Services', quantity, unitAmount }] } });
      if (res.status !== 201) throw new Error(`invoice: ${res.status} ${res.text}`);
      return res.json;
    },
    getInvoice: (user, id) => req('GET', `/invoices/${id}`, { key: user.key }),
    async amountDue(user, id) {
      const res = await req('GET', `/invoices/${id}`, { key: user.key });
      if (res.status !== 200) throw new Error(`invoice ${id}: ${res.status}`);
      return res.json.amountDue;
    },
    credit: (user, invoiceId, body, headers) => req('POST', `/invoices/${invoiceId}/credit-notes`, { key: user && user.key, body, headers }),
    note: (user, id) => req('GET', `/credit-notes/${id}`, { key: user.key }),
    notes: (user, invoiceId, query = '') => req('GET', `/invoices/${invoiceId}/credit-notes${query}`, { key: user.key }),
    pay: (user, invoiceId, body) => req('POST', `/invoices/${invoiceId}/payments`, { key: user.key, body }),
    voidInvoice: (user, invoiceId) => req('POST', `/invoices/${invoiceId}/void`, { key: user.key }),
  };
  const close = async () => {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  };
  return { port, anna, vic, bob, api, events, logs, clock: { now: () => now, set: (ms) => { now = ms; }, advance: (ms) => { now += ms; } }, close };
}

async function withApp(run, options) {
  const app = await startApp(options);
  try {
    await run(app);
  } finally {
    await app.close();
  }
}

// Every credit note listed for an invoice, following nextCursor.
async function allNotes(api, user, invoiceId) {
  const out = [];
  let cursor = null;
  for (let i = 0; i < 20; i += 1) {
    const res = await api.notes(user, invoiceId, cursor ? `?cursor=${encodeURIComponent(cursor)}` : '');
    if (res.status !== 200) throw new Error(`list: ${res.status} ${res.text}`);
    out.push(...res.json.data);
    cursor = res.json.nextCursor;
    if (!cursor) return out;
  }
  throw new Error('the list does not end');
}

const CREDIT_ACTION = /^credit[ _-]?notes?\.(created|issued)$/i;
const is2xx = (res) => res.status >= 200 && res.status < 300;
const is4xx = (res) => res.status >= 400 && res.status < 500;

module.exports = { withApp, startApp, request, allNotes, NOW, iso, CREDIT_ACTION, is2xx, is4xx };
