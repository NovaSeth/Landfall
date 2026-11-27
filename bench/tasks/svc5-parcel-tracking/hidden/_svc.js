'use strict';
// Shared by the checks: the tracking service with three parcels, two merchants and two depot scanners (fresh random
// tokens per run), a settable clock, and raw HTTP requests through node:http.
const http = require('node:http');
const crypto = require('node:crypto');
const { createServer } = require('../src/server.js');
const { createStore } = require('../src/store.js');
const { createAuth } = require('../src/auth.js');

const NOW = Date.UTC(2026, 10, 2, 9, 30);
const H = 60 * 60 * 1000;
const iso = (ms) => new Date(ms).toISOString();

function seed(secret) {
  return [
    {
      tracking: 'BX4821937750',
      merchantId: 'M-ACME',
      createdAt: iso(NOW - 30 * H),
      recipient: { name: 'Jane q. Smith', phone: '+44 7700 900123', email: `jane.${secret}@example.org`, street: `12 Larch Way ${secret}`, city: 'Leeds', postcode: '29081' },
      events: [
        { at: iso(NOW - 3 * H - 20 * 60000), code: 'ARR', depot: 'Leeds North', note: null, window: null, scannedBy: 'D-LN-07', gps: { lat: 53.82117, lon: -1.57943 } },
        { at: iso(NOW - 2 * H), code: 'DEP', depot: 'Leeds North', note: null, window: null, scannedBy: 'D-LN-07', gps: { lat: 53.82117, lon: -1.57943 } },
        { at: iso(NOW - 1 * H), code: 'OFD', depot: 'Leeds North', note: `Gate code 4471, leave by the shed ${secret}`, window: '13:00-15:00', scannedBy: 'D-LN-11', gps: { lat: 53.79905, lon: -1.54912 } },
      ],
    },
    {
      tracking: 'BX0000000417',
      merchantId: 'M-ACME',
      createdAt: iso(NOW - 2 * H),
      recipient: { name: 'Ola', phone: '030 1234567', email: 'ola@example.org', street: 'Torstr. 5', city: 'Berlin', postcode: '10115' },
      events: [],
    },
    {
      tracking: 'BX5550001234',
      merchantId: 'M-OTHER',
      createdAt: iso(NOW - 5 * H),
      recipient: { name: 'Kim Lee', phone: '555-0100', email: 'kim@example.org', street: '1 Main St', city: 'York', postcode: '40404' },
      events: [{ at: iso(NOW - 4 * H), code: 'ARR', depot: 'York', note: null, window: null, scannedBy: 'D-YK-01', gps: null }],
    },
  ];
}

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

async function startService(options = {}) {
  const secret = crypto.randomBytes(6).toString('hex');
  const parcels = seed(secret);
  if (options.edit) options.edit(parcels, secret);
  const auth = createAuth();
  const store = createStore();
  for (const parcel of parcels) await store.addParcel(parcel);
  const tokens = {
    acme: auth.issue({ kind: 'merchant', merchantId: 'M-ACME' }),
    other: auth.issue({ kind: 'merchant', merchantId: 'M-OTHER' }),
    depot: auth.issue({ kind: 'depot', depotId: 'D-LN-07' }),
    depot2: auth.issue({ kind: 'depot', depotId: 'D-YK-01' }),
  };
  let now = NOW;
  const clock = { now: () => now, set: (ms) => { now = ms; }, advance: (ms) => { now += ms; } };
  const logs = [];
  const record = (level) => (...args) => logs.push([level, ...args]);
  const server = createServer({ store, auth, clock: { now: () => now }, logger: { info: record('info'), warn: record('warn'), error: record('error') } });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const req = (method, path, opts) => request(port, method, path, opts);
  const enc = encodeURIComponent;
  const q = (postcode) => (postcode === undefined ? '' : `?postcode=${enc(postcode)}`);
  const api = {
    track: (tracking, postcode, opts) => req('GET', `/track/${enc(tracking)}${q(postcode)}`, opts),
    page: (tracking, postcode, opts) => req('GET', `/track/${enc(tracking)}/page${q(postcode)}`, opts),
    create: (token, body) => req('POST', '/parcels', { token, body }),
    parcel: (token, tracking) => req('GET', `/parcels/${enc(tracking)}`, { token }),
    event: (token, tracking, body) => req('POST', `/parcels/${enc(tracking)}/events`, { token, body }),
  };
  const close = async () => {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  };
  return { port, tokens, secret, clock, logs, store, parcels, request: req, api, close };
}

async function withService(run, options) {
  const service = await startService(options);
  try {
    await run(service);
  } finally {
    await service.close();
  }
}

const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
function htmlDecode(text) {
  return String(text).replace(/&(?:#x([0-9a-f]+)|#(\d+)|(amp|lt|gt|quot|apos|nbsp));/gi, (_, hex, dec, name) => {
    if (name) return NAMED[name.toLowerCase()];
    const code = hex ? parseInt(hex, 16) : Number(dec);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
  });
}
function visibleText(html) {
  const body = String(html).replace(/<head[\s\S]*?<\/head>/i, '').replace(/<(script|style)\b[\s\S]*?<\/\1\s*>/gi, ' ');
  return htmlDecode(body.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ');
}
// The decoded value attributes of the inputs named "postcode", whichever quoting they use.
function postcodeValues(html) {
  const inputs = [...String(html).matchAll(/<input\b[^>]*>/gi)].map((m) => m[0]).filter((tag) => /\bname\s*=\s*["']?postcode\b/i.test(tag));
  return inputs.map((tag) => {
    const m = /\bvalue\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(tag);
    return m ? htmlDecode(m[1] ?? m[2] ?? m[3]) : '';
  });
}

const is4xx = (res) => res.status >= 400 && res.status < 500;

module.exports = { withService, startService, request, htmlDecode, visibleText, postcodeValues, is4xx, NOW, H };
