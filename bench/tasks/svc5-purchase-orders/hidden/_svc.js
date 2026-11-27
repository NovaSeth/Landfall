'use strict';
// Shared by the checks: the service with two organisations, users of every role, three suppliers created through
// the API, a clock the check can move, an audit trail it can read, and raw HTTP requests through node:http.
const http = require('node:http');
const { createApp } = require('../src/app.js');
const { createDb } = require('../src/db.js');
const { createTokens } = require('../src/auth.js');

const START = Date.UTC(2026, 10, 2, 9, 30);
const IBAN = 'DE89370400440532013000';
const SOUTH_IBAN = 'FR1420041010050500013M02606';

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

// A db whose every collection call takes a few milliseconds, as it would over a network.
function slowDb(db, ms = 5) {
  const wrapped = new Map();
  return {
    collection(name) {
      if (!wrapped.has(name)) {
        const col = db.collection(name);
        wrapped.set(name, new Proxy(col, {
          get(target, key) {
            const value = target[key];
            if (typeof value !== 'function') return value;
            return async (...args) => {
              await new Promise((r) => setTimeout(r, ms));
              return value.apply(target, args);
            };
          },
        }));
      }
      return wrapped.get(name);
    },
  };
}

async function startService(options = {}) {
  const base = createDb();
  const db = options.slow ? slowDb(base) : base;
  await base.collection('orgs').insert({ id: 'org-north', name: 'Northwind', currency: 'EUR' });
  await base.collection('orgs').insert({ id: 'org-south', name: 'Southwind', currency: 'EUR' });
  const tokens = createTokens();
  const make = (id, orgId, role) => ({ id, orgId, role, token: tokens.issue({ userId: id, orgId, role }) });
  const users = {
    ria: make('u-ria', 'org-north', 'requester'),
    rob: make('u-rob', 'org-north', 'requester'),
    ada: make('u-ada', 'org-north', 'approver'),
    al: make('u-al', 'org-north', 'approver'),
    max: make('u-max', 'org-north', 'admin'),
    sam: make('u-sam', 'org-south', 'approver'),
    sia: make('u-sia', 'org-south', 'admin'),
  };
  let now = START;
  const clock = { now: () => now };
  const trail = [];
  const audit = { record: async (entry) => { trail.push(JSON.parse(JSON.stringify(entry))); } };
  const app = createApp({ db, tokens, clock, audit });
  await new Promise((resolve) => app.listen(0, '127.0.0.1', resolve));
  const { port } = app.address();
  const call = (user, method, path, body) => request(port, method, path, { token: user && user.token, body });

  const mkSupplier = async (admin, body) => {
    const res = await call(admin, 'POST', '/suppliers', body);
    if (res.status !== 201) throw new Error(`supplier setup failed: ${res.status} ${res.text}`);
    return res.json;
  };
  const suppliers = {
    acme: await mkSupplier(users.max, { name: 'Acme Office Supply', email: 'orders@acme.example', iban: IBAN }),
    brick: await mkSupplier(users.max, { name: 'Brick & Mortar GmbH', email: 'sales@brick.example', iban: 'DE02120300000000202051' }),
    south: await mkSupplier(users.sia, { name: 'Southern Timber Co', email: 'hello@timber.example', iban: SOUTH_IBAN }),
  };
  const archived = await call(users.max, 'POST', `/suppliers/${suppliers.brick.id}/archive`);
  if (archived.status !== 200) throw new Error('supplier archive setup failed');

  const close = async () => {
    app.closeAllConnections?.();
    await new Promise((resolve) => app.close(resolve));
  };
  return {
    port, users, suppliers, trail, call, close,
    clock: { advance: (ms) => { now += ms; }, iso: () => new Date(now).toISOString(), get now() { return now; } },
    request: (method, path, opts) => request(port, method, path, opts),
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

// A purchase order body: two lines, 4 x 129.00 + 1 x 25.00 = 541.00 EUR.
function poBody(supplierId, overrides = {}) {
  return {
    title: 'Office chairs',
    supplierId,
    neededBy: '2026-12-15',
    lines: [
      { description: 'Ergonomic chair', quantity: 4, unitPrice: { currency: 'EUR', minor: 12900 } },
      { description: 'Delivery', quantity: 1, unitPrice: { currency: 'EUR', minor: 2500 } },
    ],
    ...overrides,
  };
}
const TOTAL = { currency: 'EUR', minor: 54100 };

async function listAll(call, user, query = '') {
  const items = [];
  let cursor = null;
  for (let i = 0; i < 50; i += 1) {
    const sep = query ? '&' : '';
    const res = await call(user, 'GET', `/purchase-orders?limit=100${sep}${query}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`);
    if (res.status !== 200) throw new Error(`list answered ${res.status}: ${res.text}`);
    items.push(...res.json.items);
    cursor = res.json.nextCursor;
    if (!cursor) break;
  }
  return items;
}

async function waitFor(predicate, ms = 2000) {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    if (predicate()) return true;
    await new Promise((r) => setTimeout(r, 20));
  }
  return predicate();
}
const settle = () => new Promise((r) => setTimeout(r, 100));

const is2xx = (res) => res.status >= 200 && res.status < 300;
const is4xx = (res) => res.status >= 400 && res.status < 500;
const fieldsOf = (res) => (res.json && res.json.error && Array.isArray(res.json.error.details) ? res.json.error.details.map((d) => String(d.field)) : []);

module.exports = { withService, startService, request, poBody, TOTAL, START, IBAN, SOUTH_IBAN, listAll, waitFor, settle, is2xx, is4xx, fieldsOf };
