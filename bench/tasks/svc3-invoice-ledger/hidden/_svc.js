'use strict';
// Shared by the checks: the service with three keys (a clerk and a viewer of tenant A, a clerk of tenant B), a
// clock the check can move, a recording logger, raw HTTP requests, and an RFC 4180 reader for the ';' CSV export.
const http = require('node:http');
const { createServer } = require('../src/server.js');
const { createDb } = require('../src/db.js');
const { createApiKeys } = require('../src/api-keys.js');

const NOW = Date.UTC(2026, 10, 2, 9, 30); // 2026-11-02

function request(port, method, path, { body, key, headers = {}, timeoutMs = 5000 } = {}) {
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
        resolve({ status: res.statusCode, headers: res.headers, text, json });
      });
      res.on('error', reject);
    });
    const timer = setTimeout(() => { req.destroy(); resolve({ status: 0, headers: {}, text: '', json: undefined, timedOut: true }); }, timeoutMs);
    req.on('error', (e) => { clearTimeout(timer); reject(e); });
    if (payload) req.write(payload);
    req.end();
  });
}

// A store whose every call takes a few milliseconds, as it does over a network.
function slowed(db, ms = 5) {
  const wrap = (collection) => new Proxy(collection, {
    get(target, key) {
      const value = target[key];
      if (typeof value !== 'function') return value;
      return async (...args) => {
        await new Promise((r) => setTimeout(r, ms));
        return value.apply(target, args);
      };
    },
  });
  const cache = new Map();
  return { ...db, collection: (name) => { if (!cache.has(name)) cache.set(name, wrap(db.collection(name))); return cache.get(name); } };
}

async function startService(options = {}) {
  const db = options.slow ? slowed(createDb()) : createDb();
  const apiKeys = createApiKeys();
  const anna = { user: 'user-anna', key: apiKeys.issue({ tenant: 'tenant-a', user: 'user-anna', role: 'clerk' }) };
  const vera = { user: 'user-vera', key: apiKeys.issue({ tenant: 'tenant-a', user: 'user-vera', role: 'viewer' }) };
  const bob = { user: 'user-bob', key: apiKeys.issue({ tenant: 'tenant-b', user: 'user-bob', role: 'clerk' }) };
  const clock = { t: NOW, now() { return this.t; } };
  const logs = [];
  const record = (level) => (...args) => logs.push([level, ...args]);
  const server = createServer({ db, apiKeys, clock, logger: { info: record('info'), warn: record('warn'), error: record('error') } });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address();
  const req = (method, path, opts) => request(port, method, path, opts);
  const api = {
    create: (key, body) => req('POST', '/invoices', { key, body }),
    get: (key, id) => req('GET', `/invoices/${encodeURIComponent(id)}`, { key }),
    list: (key, query = '') => req('GET', `/invoices${query}`, { key }),
    patch: (key, id, body) => req('PATCH', `/invoices/${encodeURIComponent(id)}`, { key, body }),
    issue: (key, id) => req('POST', `/invoices/${encodeURIComponent(id)}/issue`, { key }),
    void: (key, id) => req('POST', `/invoices/${encodeURIComponent(id)}/void`, { key }),
    csv: (key) => req('GET', '/invoices/export.csv', { key }),
  };
  const close = async () => {
    server.closeAllConnections?.();
    await new Promise((r) => server.close(r));
  };
  return { port, db, clock, logs, anna, vera, bob, request: req, api, close };
}

async function withService(run, options) {
  const service = await startService(options);
  try {
    await run(service);
  } finally {
    await service.close();
  }
}

// A small valid invoice body.
const invoice = (over = {}) => ({
  customer_name: 'Hurtownia Wisła Sp. z o.o.',
  lines: [{ description: 'Paper A4', quantity: 3, unit_price: '0.50', vat_rate: 23 }],
  ...over,
});

// RFC 4180 with ';' as the separator: records end with CRLF, a field may be quoted ("" is a quote inside one),
// and inside quotes CR, LF and ';' are data. Returns an array of records (arrays of strings). Throws on text that
// does not follow the rules, so a broken file fails the check that reads it.
function parseCsv(text) {
  const records = [];
  let record = [];
  let field = '';
  let i = 0;
  let quoted = false;
  let fieldStart = true;
  while (i < text.length) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i += 2; continue; }
        quoted = false; i += 1;
        if (i < text.length && text[i] !== ';' && text[i] !== '\r') throw new Error(`text after a closing quote at ${i}`);
        continue;
      }
      field += c; i += 1; continue;
    }
    if (c === '"' && fieldStart) { quoted = true; fieldStart = false; i += 1; continue; }
    if (c === '"') throw new Error(`a quote inside an unquoted field at ${i}`);
    if (c === ';') { record.push(field); field = ''; fieldStart = true; i += 1; continue; }
    if (c === '\r') {
      if (text[i + 1] !== '\n') throw new Error(`CR without LF at ${i}`);
      record.push(field); records.push(record); record = []; field = ''; fieldStart = true; i += 2; continue;
    }
    if (c === '\n') throw new Error(`a bare LF outside quotes at ${i}`);
    field += c; fieldStart = false; i += 1;
  }
  if (quoted) throw new Error('an unterminated quoted field');
  if (field !== '' || record.length > 0) throw new Error('the last record does not end with CRLF');
  return records;
}

const HEADER = ['invoice_no', 'issue_date', 'due_date', 'customer_ref', 'customer_name', 'currency', 'net', 'vat', 'gross', 'status'];
const INVOICE_KEYS = ['created_by', 'currency', 'customer_name', 'customer_ref', 'due_date', 'id', 'invoice_no', 'issue_date', 'lines', 'note', 'status', 'totals'];

module.exports = { withService, startService, request, invoice, parseCsv, HEADER, INVOICE_KEYS, NOW };
