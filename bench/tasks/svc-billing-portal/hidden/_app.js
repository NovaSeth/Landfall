'use strict';
// Shared by the hidden checks: one store, two tenants with fresh random API keys, a settable clock, and one or more
// instances of the service (createServer from src/server.js) sharing that store, plus raw HTTP helpers.
const http = require('node:http');
const crypto = require('node:crypto');
const { createServer } = require('../src/server.js');
const { createStore } = require('./_store.js');

const NOV_30 = Date.UTC(2026, 10, 30, 12, 0, 0);
const rand = (n = 8) => crypto.randomBytes(n).toString('hex');
const agent = new http.Agent({ keepAlive: true, maxSockets: 256 });

function rawRequest(port, method, path, { headers = {}, body, timeoutMs = 8000 } = {}) {
  return new Promise((resolve, reject) => {
    let payload = null;
    const allHeaders = { ...headers };
    if (body !== undefined) {
      payload = Buffer.isBuffer(body) ? body : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
      if (!Object.keys(allHeaders).some((h) => h.toLowerCase() === 'content-type')) allHeaders['content-type'] = 'application/json';
      allHeaders['content-length'] = payload.length;
    }
    const started = Date.now();
    const req = http.request({ host: '127.0.0.1', port, method, path, headers: allHeaders, agent }, (res) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        let json;
        try { json = JSON.parse(text); } catch { json = undefined; }
        resolve({ status: res.statusCode, headers: res.headers, type: String(res.headers['content-type'] || ''), text, json, ms: Date.now() - started });
      });
      res.on('error', reject);
    });
    req.setTimeout(timeoutMs, () => req.destroy(new Error(`${method} ${path} timed out after ${timeoutMs} ms`)));
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

const sign = (secret, raw) => crypto.createHmac('sha256', secret).update(raw).digest('hex');
const line = (description, quantity, unitPrice, vatRate = 23) => ({ description, quantity, unitPrice, vatRate });

async function withPortal(run, { webhookSecret, instances = 1, latencyMs = 1 } = {}) {
  const secret = webhookSecret === undefined ? `whsec_${rand(16)}` : webhookSecret;
  const store = createStore({ latencyMs });
  const acme = { id: `t-acme-${rand(3)}`, name: 'Acme Hosting sp. z o.o.', apiKey: `ak_${rand(16)}` };
  const globex = { id: `t-globex-${rand(3)}`, name: 'Globex Polska S.A.', apiKey: `ak_${rand(16)}` };
  const byKey = new Map([acme, globex].map((t) => [t.apiKey, { id: t.id, name: t.name }]));
  const tenants = { authenticate: (key) => (typeof key === 'string' && byKey.has(key) ? { ...byKey.get(key) } : null) };
  let now = NOV_30;
  const clock = { now: () => now };
  const logger = { info() {}, warn() {}, error() {} };
  const config = secret === null ? {} : { webhookSecret: secret };
  const servers = [];
  for (let i = 0; i < instances; i += 1) {
    const server = createServer({ store, tenants, clock, config, logger });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    servers.push(server);
  }
  const ports = servers.map((s) => s.address().port);
  const request = (method, path, options = {}) => rawRequest(ports[(options.instance ?? 0) % ports.length], method, path, options);

  // A client for one tenant: JSON calls with that tenant's API key.
  const client = (tenant) => {
    const headers = { 'x-api-key': tenant.apiKey };
    const api = {
      get: (path, options = {}) => request('GET', path, { ...options, headers: { ...headers, ...(options.headers || {}) } }),
      post: (path, body, options = {}) => request('POST', path, { ...options, body, headers: { ...headers, ...(options.headers || {}) } }),
      async customer(name) {
        const res = await api.post('/customers', { name });
        if (res.status !== 201 && res.status !== 200) throw new Error(`POST /customers answered ${res.status}: ${res.text}`);
        return res.json;
      },
      async invoice(body, options) {
        const res = await api.post('/invoices', body, options);
        if (res.status !== 201 && res.status !== 200) throw new Error(`POST /invoices answered ${res.status}: ${res.text}`);
        return res.json;
      },
    };
    return api;
  };

  const webhook = (raw, signature, options = {}) => {
    const headers = { 'content-type': 'application/json' };
    if (signature !== undefined) headers['x-signature'] = signature;
    return request('POST', '/webhooks/payments', { ...options, body: Buffer.isBuffer(raw) ? raw : Buffer.from(raw), headers: { ...headers, ...(options.headers || {}) } });
  };
  const signedWebhook = (event, options) => {
    const raw = typeof event === 'string' ? event : JSON.stringify(event);
    return webhook(raw, sign(secret || '', raw), options);
  };

  try {
    await run({
      store, clock: { set: (ms) => { now = ms; }, get: () => now }, secret, acme, globex,
      A: client(acme), B: client(globex), request, webhook, signedWebhook, sign, rand,
    });
  } finally {
    for (const server of servers) {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    }
  }
}

// RFC 4180 parser: quoted fields with doubled quotes, CRLF or LF record ends; a trailing empty record is dropped.
// A leading byte order mark (which some exporters add for spreadsheets) is ignored.
function parseCsv(input) {
  const text = input.replace(/^\uFEFF/, '');
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') { field += '"'; i += 2; continue; }
        quoted = false; i += 1; continue;
      }
      field += ch; i += 1; continue;
    }
    if (ch === '"' && field === '') { quoted = true; i += 1; continue; }
    if (ch === ',') { row.push(field); field = ''; i += 1; continue; }
    if (ch === '\r' && text[i + 1] === '\n') { row.push(field); rows.push(row); row = []; field = ''; i += 2; continue; }
    if (ch === '\n') { row.push(field); rows.push(row); row = []; field = ''; i += 1; continue; }
    field += ch; i += 1;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return rows;
}

module.exports = { withPortal, parseCsv, line, sign, rand, NOV_30 };
