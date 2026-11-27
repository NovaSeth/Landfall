'use strict';
// Shared by the checks: the service with seeded orders, two customers and two staff members, a clock the check can
// move, a fake payment provider that records refunds, and the published events.
const http = require('node:http');
const { createApp } = require('../src/app.js');
const { createDb } = require('../src/db.js');
const { createAuth } = require('../src/auth.js');

const START = Date.UTC(2026, 10, 2, 9, 30);
const PROBLEM = 'https://merchdesk.example/problems/';

const ORDERS = [
  // 3 x 16.99 + 1 x 9.99 = 60.96, minus a 5.00 voucher = 55.96, spread over the lines.
  { id: 'o-ana-1', customerId: 'c-ana', status: 'delivered', placedAt: '2026-10-20T10:00:00.000Z', deliveredAt: '2026-10-23T12:00:00.000Z', currency: 'EUR', paymentId: 'pay_ana_1', discount: '5.00',
    lines: [{ lineId: 'l-tee', sku: 'TEE-BLK-M', name: 'Tour tee', unitPrice: '16.99', quantity: 3 }, { lineId: 'l-cap', sku: 'CAP-BLK', name: 'Cap', unitPrice: '9.99', quantity: 1 }] },
  { id: 'o-ana-2', customerId: 'c-ana', status: 'shipped', placedAt: '2026-10-30T10:00:00.000Z', deliveredAt: null, currency: 'EUR', paymentId: 'pay_ana_2', discount: '0.00',
    lines: [{ lineId: 'l-1', sku: 'MUG-01', name: 'Mug', unitPrice: '12.00', quantity: 2 }] },
  { id: 'o-ana-old', customerId: 'c-ana', status: 'delivered', placedAt: '2026-08-25T10:00:00.000Z', deliveredAt: '2026-09-01T09:00:00.000Z', currency: 'EUR', paymentId: 'pay_ana_old', discount: '0.00',
    lines: [{ lineId: 'l-1', sku: 'MUG-01', name: 'Mug', unitPrice: '12.00', quantity: 2 }] },
  // Delivered at 00:30 on 4 October in Berlin (22:30 UTC on 3 October): returns until 3 November 23:59:59 Berlin.
  { id: 'o-ana-edge', customerId: 'c-ana', status: 'delivered', placedAt: '2026-09-28T10:00:00.000Z', deliveredAt: '2026-10-03T22:30:00.000Z', currency: 'EUR', paymentId: 'pay_ana_edge', discount: '0.00',
    lines: [{ lineId: 'l-1', sku: 'POSTER-A2', name: 'Poster', unitPrice: '8.00', quantity: 2 }] },
  { id: 'o-ana-bulk', customerId: 'c-ana', status: 'delivered', placedAt: '2026-10-21T10:00:00.000Z', deliveredAt: '2026-10-24T12:00:00.000Z', currency: 'EUR', paymentId: 'pay_ana_bulk', discount: '0.00',
    lines: [{ lineId: 'l-1', sku: 'PIN-01', name: 'Pin', unitPrice: '2.50', quantity: 40 }, { lineId: 'l-2', sku: 'HOODIE-M', name: 'Hoodie', unitPrice: '45.00', quantity: 4 }, { lineId: 'l-3', sku: 'HOODIE-L', name: 'Hoodie', unitPrice: '45.00', quantity: 4 }] },
  { id: 'o-ben-1', customerId: 'c-ben', status: 'delivered', placedAt: '2026-10-22T10:00:00.000Z', deliveredAt: '2026-10-25T12:00:00.000Z', currency: 'EUR', paymentId: 'pay_ben_1', discount: '0.00',
    lines: [{ lineId: 'l-1', sku: 'SCARF-01', name: 'Scarf', unitPrice: '25.00', quantity: 2 }] },
];

// An order the check adds: three tees with a voucher, so that the paid amount does not split into equal cents.
function discountedOrder(id, customerId = 'c-ana') {
  return { id, customerId, status: 'delivered', placedAt: '2026-10-26T10:00:00.000Z', deliveredAt: '2026-10-28T12:00:00.000Z', currency: 'EUR', paymentId: `pay_${id}`, discount: '7.00',
    lines: [{ lineId: 'l-tee', sku: 'TEE-WHT-S', name: 'Tour tee', unitPrice: '16.99', quantity: 3 }, { lineId: 'l-bag', sku: 'TOTE-01', name: 'Tote bag', unitPrice: '14.50', quantity: 1 }] };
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

// Every table call takes a few milliseconds, as over a network; locks pass through.
function slowDb(db, ms = 5) {
  const wrapped = new Map();
  return {
    lock: (...args) => db.lock(...args),
    table(name) {
      if (!wrapped.has(name)) {
        const table = db.table(name);
        wrapped.set(name, new Proxy(table, {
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

function createPayments() {
  const fake = { refunds: [], attempts: 0, failures: 0, delayMs: 10 };
  fake.refund = async (args) => {
    fake.attempts += 1;
    await new Promise((r) => setTimeout(r, fake.delayMs));
    if (fake.failures > 0) {
      fake.failures -= 1;
      throw new Error('provider unavailable (503)');
    }
    const refundId = `re_${fake.refunds.length + 1}_${Math.random().toString(36).slice(2, 8)}`;
    fake.refunds.push({ ...args, refundId });
    return { refundId };
  };
  return fake;
}

async function startService(options = {}) {
  const base = createDb();
  for (const order of [...ORDERS, ...(options.orders ?? [])]) await base.table('orders').insert(order);
  const db = options.slow ? slowDb(base) : base;
  const auth = createAuth();
  const make = (id, role) => ({ id, role, token: auth.issue({ id, role }) });
  const users = { ana: make('c-ana', 'customer'), ben: make('c-ben', 'customer'), sam: make('s-sam', 'staff'), tia: make('s-tia', 'staff') };
  let now = START;
  const published = [];
  const payments = createPayments();
  const app = createApp({
    db,
    auth,
    clock: { now: () => now },
    events: { publish: async (type, data) => { published.push({ type, data: JSON.parse(JSON.stringify(data)) }); } },
    payments,
  });
  await new Promise((resolve) => app.listen(0, '127.0.0.1', resolve));
  const { port } = app.address();
  const call = (user, method, path, body) => request(port, method, path, { token: user && user.token, body });
  const close = async () => {
    app.closeAllConnections?.();
    await new Promise((resolve) => app.close(resolve));
  };
  return {
    port, users, call, close, payments, published,
    request: (method, path, opts) => request(port, method, path, opts),
    clock: { set: (ms) => { now = ms; }, advance: (ms) => { now += ms; }, iso: () => new Date(now).toISOString() },
    paidOf: async (orderId, lineId) => {
      const res = await call(users.sam, 'GET', `/orders/${orderId}`);
      const line = res.json.lines.find((l) => l.lineId === lineId);
      return cents(line.paid);
    },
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

const cents = (amount) => {
  if (typeof amount !== 'string' || !/^\d+\.\d{2}$/.test(amount)) throw new Error(`not an amount: ${JSON.stringify(amount)}`);
  const [u, c] = amount.split('.');
  return Number(u) * 100 + Number(c);
};

async function waitFor(predicate, ms = 2000) {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    if (predicate()) return true;
    await new Promise((r) => setTimeout(r, 20));
  }
  return predicate();
}
const settle = () => new Promise((r) => setTimeout(r, 150));

const is2xx = (res) => res.status >= 200 && res.status < 300;
const is4xx = (res) => res.status >= 400 && res.status < 500;
const pointersOf = (res) => (res.json && Array.isArray(res.json.errors) ? res.json.errors.map((e) => e.pointer ?? e.parameter) : []);
const isProblem = (res, kind) => /application\/problem\+json/.test(String(res.headers['content-type'])) && res.json && res.json.type === `${PROBLEM}${kind}` && res.json.status === res.status && typeof res.json.title === 'string';

module.exports = { withService, startService, request, discountedOrder, START, PROBLEM, cents, waitFor, settle, is2xx, is4xx, pointersOf, isProblem };
