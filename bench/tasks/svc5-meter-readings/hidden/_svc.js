'use strict';
// Shared by the checks: the readings service on a fresh data directory seeded in the documented file format, a
// movable clock, customers anna (A-100) and jan (A-200), a meter reader and billing. Requests go through node:http.
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createServer } = require('../src/server.js');
const { createFileStore } = require('../src/files.js');
const { createAuth } = require('../src/auth.js');

const START = Date.UTC(2026, 2, 10, 12, 0, 0); // 2026-03-10T12:00:00.000Z

const SEED = {
  'accounts/A-100.json': { account: 'A-100', meters: ['40000001', '40000002'] },
  'accounts/A-200.json': { account: 'A-200', meters: ['40000003'] },
  'meters/40000001.json': {
    meter: '40000001',
    account: 'A-100',
    readings: [
      { value: '12345.6', kwh: null, takenAt: '2026-01-31T09:12:00.000Z', source: 'reader', by: 'r-7', gps: '52.2297,21.0122' },
      { value: '12500.0', kwh: '154.4', takenAt: '2026-02-28T17:40:03.000Z', source: 'customer', by: null, gps: null },
    ],
  },
  'meters/40000002.json': { meter: '40000002', account: 'A-100', readings: [] },
  'meters/40000003.json': {
    meter: '40000003',
    account: 'A-200',
    readings: [{ value: '99950.0', kwh: null, takenAt: '2026-02-15T08:00:00.000Z', source: 'reader', by: 'r-7', gps: '50.06,19.94' }],
  },
};

function seedDir(root) {
  for (const [name, doc] of Object.entries(SEED)) {
    fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
    fs.writeFileSync(path.join(root, name), JSON.stringify(doc));
  }
}

function request(port, method, p, { token, body, raw, timeoutMs = 5000 } = {}) {
  return new Promise((resolve, reject) => {
    const payload = raw !== undefined ? Buffer.from(raw) : body === undefined ? null : Buffer.from(JSON.stringify(body));
    const headers = {};
    if (token !== undefined) headers.authorization = `Bearer ${token}`;
    if (payload) Object.assign(headers, { 'content-type': 'application/json', 'content-length': payload.length });
    const req = http.request({ host: '127.0.0.1', port, method, path: p, headers, agent: false }, (res) => {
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

// A file store wrapper whose every call takes a few milliseconds longer, as a network volume does.
const slow = (files, ms = 5) => new Proxy(files, {
  get(target, key) {
    const value = target[key];
    if (typeof value !== 'function') return value;
    return async (...args) => {
      await new Promise((r) => setTimeout(r, ms));
      return value.apply(target, args);
    };
  },
});

async function startService({ wrapFiles } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'meter-check-'));
  const root = path.join(dir, 'data');
  seedDir(root);
  let now = START;
  const clock = { now: () => now };
  const auth = createAuth();
  const base = createFileStore(root);
  const files = wrapFiles ? wrapFiles(base) : base;
  const server = createServer({ files, auth, clock, logger: { info() {}, warn() {}, error() {} } });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address();
  const t = {
    anna: auth.issueCustomer('c-anna', 'A-100'),
    jan: auth.issueCustomer('c-jan', 'A-200'),
    reader: auth.issueStaff('r-7', 'reader'),
    billing: auth.issueStaff('b-1', 'billing'),
  };
  const req = (method, p, opts) => request(port, method, p, opts);
  const api = {
    post: (who, meter, body) => req('POST', `/meters/${meter}/readings`, { token: t[who], body }),
    history: (who, meter, qs = '') => req('GET', `/meters/${meter}/readings${qs}`, { token: t[who] }),
    consumption: (who, account, qs) => req('GET', `/accounts/${account}/consumption${qs}`, { token: t[who] }),
  };
  const readMeter = (meter) => JSON.parse(fs.readFileSync(path.join(root, 'meters', `${meter}.json`), 'utf8'));
  const close = async () => {
    server.closeAllConnections?.();
    await new Promise((r) => server.close(r));
    fs.rmSync(dir, { recursive: true, force: true });
  };
  return { port, dir, root, t, req, api, readMeter, close, advance: (ms) => { now += ms; }, iso: () => new Date(now).toISOString() };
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
const documented = (r) => ({ value: r.value, kwh: r.kwh, takenAt: r.takenAt, source: r.source });

module.exports = { withService, startService, request, slow, seedDir, SEED, START, is2xx, is4xx, err, documented };
