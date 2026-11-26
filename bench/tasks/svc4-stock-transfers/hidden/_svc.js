'use strict';
// Shared by the checks: the inventory service with four warehouses, a small catalogue and users with different roles
// (fresh random tokens per run), a clock the check can move, and raw HTTP through node:http.
//
//   ines  operator in berlin, munich, hamburg, old (closed)   - seeds stock with adjustments
//   sam   operator in berlin, viewer in munich                 - dispatches berlin -> munich
//   paul  operator in munich                                   - receives in munich
//   otto  operator in berlin, no role in munich
//   vera  viewer in berlin and munich
//   nora  operator in hamburg only
const http = require('node:http');
const crypto = require('node:crypto');
const { createApp } = require('../src/app.js');
const { createStore } = require('../src/store.js');
const { createDirectory } = require('../src/directory.js');

const START = Date.UTC(2026, 10, 2, 9, 30);
const ROLES = {
  ines: { wh_berlin: 'operator', wh_munich: 'operator', wh_hamburg: 'operator', wh_old: 'operator' },
  sam: { wh_berlin: 'operator', wh_munich: 'viewer' },
  paul: { wh_munich: 'operator' },
  otto: { wh_berlin: 'operator' },
  vera: { wh_berlin: 'viewer', wh_munich: 'viewer' },
  nora: { wh_hamburg: 'operator' },
};

function request(port, method, path, { token, body, headers = {}, timeoutMs = 5000 } = {}) {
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
    timer = setTimeout(() => { req.destroy(); resolve({ status: 0, headers: {}, text: '', json: undefined, timedOut: true }); }, timeoutMs);
    req.on('error', (error) => { clearTimeout(timer); reject(error); });
    if (payload) req.write(payload);
    req.end();
  });
}

// options.wrapStore(store) may replace the store (slower, or failing on demand).
async function startService(options = {}) {
  const tokens = {};
  const users = Object.entries(ROLES).map(([name, roles]) => {
    tokens[name] = `tok-${crypto.randomBytes(18).toString('base64url')}`;
    return { id: `usr_${name}`, name, roles, token: tokens[name] };
  });
  const directory = createDirectory({
    warehouses: [
      { id: 'wh_berlin', name: 'Berlin' }, { id: 'wh_munich', name: 'Munich' },
      { id: 'wh_hamburg', name: 'Hamburg' }, { id: 'wh_old', name: 'Old depot', status: 'closed' },
    ],
    products: [{ sku: 'TSHIRT-M', name: 'T-shirt M' }, { sku: 'MUG', name: 'Mug' }, { sku: 'CAP', name: 'Cap' }],
    users,
  });
  const store = options.wrapStore ? options.wrapStore(createStore()) : createStore();
  let now = START;
  const logs = [];
  const record = (level) => (...args) => logs.push([level, ...args]);
  const server = createApp({ store, directory, clock: { now: () => now }, logger: { info: record('info'), warn: record('warn'), error: record('error') } });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const req = (method, path, opts) => request(port, method, path, opts);

  const api = {
    dispatch: (name, body, headers) => req('POST', '/transfers', { token: tokens[name], body, headers }),
    receive: (name, id, headers) => req('POST', `/transfers/${encodeURIComponent(id)}/receive`, { token: tokens[name], headers }),
    cancel: (name, id, headers) => req('POST', `/transfers/${encodeURIComponent(id)}/cancel`, { token: tokens[name], headers }),
    get: (name, id) => req('GET', `/transfers/${encodeURIComponent(id)}`, { token: tokens[name] }),
    list: (name, query = '') => req('GET', `/transfers${query}`, { token: tokens[name] }),
  };
  // Puts `quantity` units of `sku` into a warehouse with an adjustment (ines is operator everywhere).
  async function seed(warehouseId, sku, quantity) {
    const res = await req('POST', '/adjustments', { token: tokens.ines, body: { warehouse_id: warehouseId, sku, delta: quantity, reason: 'opening stock' } });
    if (res.status !== 201) throw new Error(`could not seed stock: ${res.status} ${res.text}`);
  }
  async function stock(warehouseId, sku) {
    const res = await req('GET', `/warehouses/${warehouseId}/stock/${sku}`, { token: tokens.ines });
    if (res.status !== 200) throw new Error(`could not read stock: ${res.status} ${res.text}`);
    return res.json.quantity;
  }
  // Sum of the movement ledger of a warehouse for a SKU, through every page.
  async function ledger(warehouseId, sku) {
    let sum = 0;
    let token = null;
    for (let pages = 0; pages < 100; pages += 1) {
      const res = await req('GET', `/warehouses/${warehouseId}/movements?sku=${sku}&page_size=200${token ? `&page_token=${encodeURIComponent(token)}` : ''}`, { token: tokens.ines });
      if (res.status !== 200) throw new Error(`could not read movements: ${res.status} ${res.text}`);
      for (const m of res.json.data) sum += m.delta;
      token = res.json.next_page_token;
      if (!token) break;
    }
    return sum;
  }
  const transfer = (overrides = {}) => ({ from_warehouse_id: 'wh_berlin', to_warehouse_id: 'wh_munich', sku: 'MUG', quantity: 1, ...overrides });

  const close = async () => {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  };
  return { port, tokens, request: req, api, seed, stock, ledger, transfer, logs, close, advance: (ms) => { now += ms; }, now: () => now };
}

async function withService(run, options) {
  const service = await startService(options);
  try {
    await run(service);
  } finally {
    await service.close();
  }
}

const settle = (ms = 100) => new Promise((resolve) => setTimeout(resolve, ms));
const is2xx = (res) => res.status >= 200 && res.status < 300;
const is4xx = (res) => res.status >= 400 && res.status < 500;

// A store whose every call takes a few milliseconds, as over a network.
const slow = (store, ms = 5) => new Proxy(store, {
  get(target, key) {
    const value = target[key];
    if (typeof value !== 'function') return value;
    return async (...args) => {
      await new Promise((resolve) => setTimeout(resolve, ms));
      return value.apply(target, args);
    };
  },
});

module.exports = { withService, startService, settle, is2xx, is4xx, slow, START };
