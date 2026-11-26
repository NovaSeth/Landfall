'use strict';
// Shared by the checks: the back office with several shops (records as docs/data.md describes them, written straight
// into the store the way the storefront does), staff sessions per shop and role, a fixed clock, a recording audit
// trail, raw HTTP, and an RFC 4180 parser for the CSV that comes back.
const http = require('node:http');
const crypto = require('node:crypto');
const { createApp } = require('../src/app.js');
const { createStore } = require('../src/store.js');
const { createStaff } = require('../src/staff.js');

const NOW = Date.UTC(2026, 10, 20, 9, 30);
const COLUMNS = ['order_number', 'placed_at', 'status', 'customer_name', 'customer_email', 'ship_city', 'ship_country', 'items', 'total', 'currency', 'note'];

const SHOPS = {
  berlin: { id: 'shop-berlin', slug: 'north-coffee', name: 'North Coffee', currency: 'EUR', timeZone: 'Europe/Berlin' },
  other: { id: 'shop-other', slug: 'tea-house', name: 'Tea House', currency: 'EUR', timeZone: 'UTC' },
  ny: { id: 'shop-ny', slug: 'bagels-ny', name: 'Bagels NY', currency: 'USD', timeZone: 'America/New_York' },
  tokyo: { id: 'shop-tokyo', slug: 'kissa', name: 'Kissa', currency: 'JPY', timeZone: 'Asia/Tokyo' },
  kuwait: { id: 'shop-kuwait', slug: 'dates-kw', name: 'Dates KW', currency: 'KWD', timeZone: 'Asia/Kuwait' },
};

function request(port, path, { token, timeoutMs = 10000 } = {}) {
  return new Promise((resolve, reject) => {
    const headers = token ? { authorization: `Bearer ${token}` } : {};
    const req = http.request({ host: '127.0.0.1', port, method: 'GET', path, headers, agent: false }, (res) => {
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
    const timer = setTimeout(() => { req.destroy(); resolve({ status: 0, headers: {}, text: '', timedOut: true }); }, timeoutMs);
    req.on('error', (e) => { clearTimeout(timer); reject(e); });
    req.end();
  });
}

// RFC 4180: records end with CRLF (a missing CRLF after the last record is accepted), quoted fields may hold commas,
// quotes (doubled) and line breaks. Throws on malformed input.
function parseCsv(text) {
  const records = [];
  let record = [];
  let i = 0;
  const n = text.length;
  if (n === 0) return records;
  for (;;) {
    let value = '';
    if (text[i] === '"') {
      i += 1;
      for (;;) {
        if (i >= n) throw new Error('unterminated quoted field');
        if (text[i] === '"') {
          if (text[i + 1] === '"') { value += '"'; i += 2; continue; }
          i += 1;
          break;
        }
        value += text[i];
        i += 1;
      }
    } else {
      while (i < n && text[i] !== ',' && text[i] !== '\r' && text[i] !== '\n') {
        if (text[i] === '"') throw new Error(`a quote inside an unquoted field at ${i}`);
        value += text[i];
        i += 1;
      }
    }
    record.push(value);
    if (i >= n) { records.push(record); return records; }
    if (text[i] === ',') { i += 1; continue; }
    if (text[i] === '\r' && text[i + 1] === '\n') {
      i += 2;
      records.push(record);
      record = [];
      if (i >= n) return records;
      continue;
    }
    throw new Error(`a record ends without CRLF at ${i}`);
  }
}

// Rows as objects keyed by the header.
function rowsOf(text) {
  const [header, ...rows] = parseCsv(text);
  return { header, rows: rows.map((r) => Object.fromEntries(header.map((h, k) => [h, r[k]]))) };
}

const slowStore = (store, ms) => new Proxy(store, {
  get(target, name) {
    const value = target[name];
    if (typeof value !== 'function') return value;
    return async (...args) => { await new Promise((r) => setTimeout(r, ms)); return value.apply(target, args); };
  },
});

async function startApp({ latencyMs = 0 } = {}) {
  const raw = createStore();
  for (const shop of Object.values(SHOPS)) await raw.insert('shops', shop);
  const staff = createStaff();
  const tokens = {};
  for (const [key, shop] of Object.entries(SHOPS)) {
    for (const role of ['packer', 'support', 'manager', 'owner']) tokens[`${key}:${role}`] = staff.signIn({ userId: `u-${key}-${role}`, shopId: shop.id, role });
  }
  const events = [];
  const store = latencyMs ? slowStore(raw, latencyMs) : raw;
  const server = createApp({ store, staff, clock: { now: () => NOW }, audit: { record: (e) => { events.push(structuredClone(e)); } } });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address();
  let seq = 0;

  const data = {
    async customer(shop, fields = {}) {
      seq += 1;
      const c = { id: `cus-${seq}-${crypto.randomBytes(3).toString('hex')}`, shopId: SHOPS[shop].id, name: 'Jane Doe', email: `jane${seq}@example.com`, phone: '+49 30 1234567', createdAt: '2026-01-10T10:00:00.000Z', lifetimeValueCents: 5000, ...fields };
      await raw.insert('customers', c);
      return c;
    },
    async order(shop, customer, fields = {}) {
      seq += 1;
      const o = {
        id: `ord-${seq}-${crypto.randomBytes(3).toString('hex')}`,
        shopId: SHOPS[shop].id,
        number: `NC-${10000 + seq}`,
        customerId: customer.id,
        placedAt: '2026-11-10T12:00:00.000Z',
        status: 'paid',
        items: [{ sku: 'BEAN-1', title: 'Beans', quantity: 1, unitPriceCents: 1000 }],
        totalCents: 1000,
        shipping: { name: customer.name, line1: 'Hauptstr. 1', city: 'Berlin', postcode: '10115', country: 'DE' },
        note: null,
        ...fields,
      };
      await raw.insert('orders', o);
      return o;
    },
  };
  const exportOrders = (who, query) => request(port, `/exports/orders.csv${query}`, { token: tokens[who] });
  const close = async () => { server.closeAllConnections?.(); await new Promise((r) => server.close(r)); };
  return { port, tokens, data, events, exportOrders, raw, close, get: (path, who) => request(port, path, { token: tokens[who] }) };
}

async function withApp(run, options) {
  const app = await startApp(options);
  try { await run(app); } finally { await app.close(); }
}

const is4xx = (r) => r.status >= 400 && r.status < 500;

module.exports = { withApp, startApp, request, parseCsv, rowsOf, NOW, COLUMNS, SHOPS, is4xx };
