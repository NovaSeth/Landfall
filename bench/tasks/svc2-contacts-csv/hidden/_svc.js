'use strict';
// Shared by the hidden checks: the service with three users (fresh random API keys per run): anna and piotr in team
// "team-a", jan in team "team-b"; a clock the check can move; counter ids; the in-memory store from src/store.js,
// optionally wrapped; raw HTTP requests through node:http.
const http = require('node:http');
const { createServer } = require('../src/server.js');
const { createStore } = require('../src/store.js');
const { createApiKeys } = require('../src/api-keys.js');
const { readCsv, writeCsv, exportRows } = require('./_csv.js');

const NOW = Date.UTC(2026, 10, 20, 8, 0);
const iso = (ms) => new Date(ms).toISOString();

function request(port, method, path, { body, key, type, headers = {}, timeoutMs = 10_000 } = {}) {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? null : Buffer.isBuffer(body) ? body : Buffer.from(String(body), 'utf8');
    const all = { ...headers };
    if (key !== undefined) all.authorization = `Bearer ${key}`;
    if (type !== undefined) all['content-type'] = type;
    if (payload) all['content-length'] = payload.length;
    let response = null;
    let timer = null;
    const done = (value) => { clearTimeout(timer); resolve(value); };
    const req = http.request({ host: '127.0.0.1', port, method, path, headers: all, agent: false }, (res) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        let json;
        try { json = JSON.parse(text); } catch { json = undefined; }
        response = { status: res.statusCode, headers: res.headers, text, json };
        done(response);
      });
      res.on('error', () => done({ status: res.statusCode, headers: res.headers, text: '', json: undefined }));
    });
    timer = setTimeout(() => {
      req.destroy();
      resolve({ status: 0, headers: {}, text: '', json: undefined, timedOut: true });
    }, timeoutMs);
    req.on('error', (error) => {
      if (response) return;
      clearTimeout(timer);
      // A server may answer a body it refuses before reading it and close the connection; a client still sending
      // then sees EPIPE or ECONNRESET instead of the answer. That is reported, not thrown.
      if (error.code === 'EPIPE' || error.code === 'ECONNRESET') return resolve({ status: 0, headers: {}, text: '', json: undefined, reset: error.code });
      reject(error);
    });
    if (payload) req.write(payload);
    req.end();
  });
}

function clientFor(port) {
  const req = (method, path, opts) => request(port, method, path, opts);
  const api = {
    req,
    importCsv: (key, csv, { type = 'text/csv; charset=utf-8', timeoutMs } = {}) => req('POST', '/contacts/import', { key, body: csv, type, timeoutMs }),
    importRows: (key, rows, opts) => api.importCsv(key, writeCsv(rows), opts),
    report: (key, id) => req('GET', `/imports/${encodeURIComponent(id)}`, { key }),
    list: (key, params = {}, opts) => req('GET', `/contacts?${new URLSearchParams(params)}`, { key, ...opts }),
    // Every contact of the caller's team, read page by page with the largest page size.
    async listAll(key) {
      const all = [];
      for (let page = 1; page < 1000; page += 1) {
        const res = await api.list(key, { page: String(page), pageSize: '100' });
        if (res.status !== 200) throw new Error(`GET /contacts answered ${res.status}: ${res.text.slice(0, 200)}`);
        all.push(...res.json.contacts);
        if (res.json.contacts.length === 0 || all.length >= res.json.total) return { contacts: all, total: res.json.total };
      }
      throw new Error('the list does not end');
    },
    exportCsv: (key) => req('GET', '/contacts/export', { key }),
    async exportRows(key) {
      const res = await api.exportCsv(key);
      if (res.status !== 200) throw new Error(`GET /contacts/export answered ${res.status}: ${res.text.slice(0, 200)}`);
      return exportRows(res.text);
    },
  };
  return api;
}

// options.wrapStore(store) may replace the store the service gets (for example with a slower one).
async function startService(options = {}) {
  let n = 0;
  let now = NOW;
  const apiKeys = createApiKeys();
  const anna = { id: 'user-anna', team: 'team-a', key: apiKeys.issue('user-anna', 'team-a') };
  const piotr = { id: 'user-piotr', team: 'team-a', key: apiKeys.issue('user-piotr', 'team-a') };
  const jan = { id: 'user-jan', team: 'team-b', key: apiKeys.issue('user-jan', 'team-b') };
  const store = createStore();
  const server = createServer({
    store: options.wrapStore ? options.wrapStore(store) : store,
    apiKeys,
    clock: { now: () => now },
    ids: () => `id-${(n += 1)}`,
    logger: { info() {}, warn() {}, error() {} },
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const close = async () => {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  };
  return { port, anna, piotr, jan, store, api: clientFor(port), setNow: (ms) => { now = ms; }, close };
}

async function withService(run, options) {
  const service = await startService(options);
  try {
    await run(service);
  } finally {
    await service.close();
  }
}

const slowStore = (ms) => (store) => new Proxy(store, {
  get(target, key) {
    const value = target[key];
    if (typeof value !== 'function') return value;
    return async (...args) => {
      await new Promise((resolve) => setTimeout(resolve, ms));
      return value.apply(target, args);
    };
  },
});

const is4xx = (res) => res.status >= 400 && res.status < 500;

module.exports = { withService, startService, clientFor, request, slowStore, readCsv, writeCsv, exportRows, NOW, iso, is4xx };
