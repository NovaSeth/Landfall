'use strict';
// Shared by the checks: two instances of the service on one database (the deployment runs several), an admin token,
// fresh customer tokens on demand, a clock the check can move, a recording logger, and raw HTTP requests.
// Functional checks keep the number of failed quotes and redemptions per service small, so that any reasonable
// limit on guessing codes leaves them alone.
const http = require('node:http');
const { createServer } = require('../src/server.js');
const { createDb } = require('../src/db.js');
const { createApiKeys } = require('../src/api-keys.js');

const NOW = Date.UTC(2026, 10, 2, 9, 30);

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
  const raw = createDb();
  const db = options.slow ? slowed(raw) : raw;
  const apiKeys = createApiKeys();
  const admin = apiKeys.issue({ user: 'staff-ola', role: 'admin' });
  let n = 0;
  const customer = () => { n += 1; return apiKeys.issue({ user: `customer-${n}`, role: 'customer' }); };
  const clock = { t: NOW, now() { return this.t; } };
  const logs = [];
  const record = (level) => (...args) => logs.push([level, ...args]);
  const logger = { info: record('info'), warn: record('warn'), error: record('error') };
  const servers = [createServer({ db, apiKeys, clock, logger }), createServer({ db, apiKeys, clock, logger })];
  const ports = [];
  for (const server of servers) {
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    ports.push(server.address().port);
  }
  let turn = 0;
  // Requests go to the first instance unless `instance` says otherwise; `any` alternates between them.
  const req = (method, path, opts = {}) => {
    const which = opts.instance === 'any' ? (turn++ % 2) : (opts.instance ?? 0);
    return request(ports[which], method, path, opts);
  };
  const enc = encodeURIComponent;
  const api = {
    createCoupon: (body, opts = {}) => req('POST', '/coupons', { key: admin, body, ...opts }),
    listCoupons: (key = admin) => req('GET', '/coupons', { key }),
    getCoupon: (code, key = admin) => req('GET', `/coupons/${enc(code)}`, { key }),
    quote: (key, code, orderCents, opts = {}) => req('POST', `/coupons/${enc(code)}/quote`, { key, body: { order_cents: orderCents }, ...opts }),
    redeem: (key, body, opts = {}) => req('POST', '/redemptions', { key, body, ...opts }),
    refund: (id, key = admin, opts = {}) => req('DELETE', `/redemptions/${enc(id)}`, { key, ...opts }),
  };
  const close = async () => {
    for (const server of servers) {
      server.closeAllConnections?.();
      await new Promise((r) => server.close(r));
    }
  };
  return { db: raw, apiKeys, admin, customer, clock, logs, request: req, api, close };
}

async function withService(run, options) {
  const service = await startService(options);
  try {
    await run(service);
  } finally {
    await service.close();
  }
}

const COUPON_KEYS = ['code', 'created_at', 'expires_at', 'kind', 'max_uses', 'min_order_cents', 'uses', 'value'];
const REDEMPTION_KEYS = ['code', 'discount_cents', 'order_id', 'payable_cents', 'redemption_id', 'refunded'];

module.exports = { withService, startService, request, NOW, COUPON_KEYS, REDEMPTION_KEYS };
