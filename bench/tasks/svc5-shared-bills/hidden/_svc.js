'use strict';
// Shared by the checks: the service with four users (fresh random tokens per run), a frozen clock and raw HTTP
// requests through node:http. options.wrapStore(store) may replace the store (for example with a slower one).
const http = require('node:http');
const { createServer } = require('../src/server.js');
const { createStore } = require('../src/store.js');
const { createUsers } = require('../src/users.js');

const NOW = Date.UTC(2026, 10, 3, 18, 0);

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
  const users = createUsers();
  const people = {};
  for (const name of ['anna', 'jan', 'mia', 'eve']) people[name] = { id: `user-${name}`, token: users.issue(`user-${name}`) };
  const store = options.wrapStore ? options.wrapStore(createStore()) : createStore();
  const logs = [];
  const record = (level) => (...args) => logs.push([level, ...args]);
  const server = createServer({ store, users, clock: { now: () => NOW }, logger: { info: record('info'), warn: record('warn'), error: record('error') } });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const call = (who, method, path, body) => request(port, method, path, { token: who ? people[who].token : undefined, body });

  // Creates a household owned by the first name, with the others added in order. Returns its id.
  async function household(...names) {
    const created = await call(names[0], 'POST', '/households', { name: `Flat of ${names.join(', ')}` });
    if (created.status !== 201) throw new Error(`create household answered ${created.status} ${created.text}`);
    for (const name of names.slice(1)) {
      const added = await call(names[0], 'POST', `/households/${created.json.id}/members`, { userId: people[name].id });
      if (added.status !== 201) throw new Error(`add member answered ${added.status} ${added.text}`);
    }
    return created.json.id;
  }
  const api = {
    expense: (who, hid, body) => call(who, 'POST', `/households/${hid}/expenses`, body),
    expenses: (who, hid) => call(who, 'GET', `/households/${hid}/expenses`),
    correct: (who, hid, eid, body) => call(who, 'PATCH', `/households/${hid}/expenses/${eid}`, body),
    pay: (who, hid, body) => call(who, 'POST', `/households/${hid}/payments`, body),
    balances: async (who, hid) => {
      const res = await call(who, 'GET', `/households/${hid}/balances`);
      if (res.status !== 200) throw new Error(`balances answered ${res.status} ${res.text}`);
      return res.json.balances;
    },
  };
  const close = async () => {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  };
  return { port, people, call, api, household, logs, close };
}

async function withService(run, options) {
  const service = await startService(options);
  try {
    await run(service);
  } finally {
    await service.close();
  }
}

// Exact money arithmetic for expectations: amount strings to BigInt cents and back.
const cents = (text) => {
  const [whole, frac = ''] = String(text).replace(/^-/, '').split('.');
  const value = BigInt(whole) * 100n + BigInt(frac.padEnd(2, '0') || '0');
  return String(text).startsWith('-') ? -value : value;
};
const money = (c) => {
  const neg = c < 0n;
  const abs = neg ? -c : c;
  return `${neg ? '-' : ''}${abs / 100n}.${String(abs % 100n).padStart(2, '0')}`;
};
// The shares of an even split, in member order (the spec's rule).
function evenShares(totalText, members) {
  const total = cents(totalText);
  const n = BigInt(members.length);
  const base = total / n;
  let rest = total - base * n;
  const out = {};
  for (const m of members) {
    out[m] = money(base + (rest > 0n ? 1n : 0n));
    if (rest > 0n) rest -= 1n;
  }
  return out;
}

// Waits a little so that work a correct service may finish after answering has finished.
const settle = () => new Promise((resolve) => setTimeout(resolve, 50));
const is4xx = (res) => res.status >= 400 && res.status < 500;

module.exports = { withService, startService, request, NOW, cents, money, evenShares, settle, is4xx };
