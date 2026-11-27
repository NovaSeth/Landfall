'use strict';
// Shared by the checks: the API and the scheduler over one database, seeded accounts (a joint account, a single one,
// another customer's), a clock the check sets, a fake transfer gateway that records what it accepted, and raw HTTP.
const http = require('node:http');
const { createApp } = require('../src/app.js');
const { createScheduler } = require('../src/scheduler.js');
const { createDb } = require('../src/db.js');
const { createAuth } = require('../src/auth.js');

const START = Date.UTC(2026, 10, 2, 9, 30); // 2 November 2026, 10:30 in Warsaw
const CREDITOR = 'DE89370400440532013000';
const CREDITOR_2 = 'GB29NWBK60161331926819';

const ACCOUNTS = [
  { id: 'acc-joint', iban: 'PL61109010140000071219812874', currency: 'PLN', status: 'open', dailyLimit: '10000.00',
    holders: [{ userId: 'u-ewa', role: 'owner' }, { userId: 'u-adam', role: 'owner' }, { userId: 'u-jan', role: 'viewer' }] },
  { id: 'acc-savings', iban: 'PL27114020040000300201355387', currency: 'PLN', status: 'open', dailyLimit: '10000.00',
    holders: [{ userId: 'u-ewa', role: 'owner' }] },
  { id: 'acc-ola', iban: 'PL83101010230000261395100000', currency: 'PLN', status: 'open', dailyLimit: '10000.00',
    holders: [{ userId: 'u-ola', role: 'owner' }] },
];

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

function slowDb(db, ms = 5) {
  const wrapped = new Map();
  return {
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

function createBank() {
  const bank = { accepted: [], attempts: 0, delayMs: 5, refuse: () => false };
  bank.submit = async (transfer) => {
    bank.attempts += 1;
    await new Promise((r) => setTimeout(r, bank.delayMs));
    if (bank.refuse(transfer)) throw new Error('AC04 closed account number');
    const transferId = `tr_${bank.accepted.length + 1}`;
    bank.accepted.push({ ...JSON.parse(JSON.stringify(transfer)), transferId });
    return { transferId };
  };
  return bank;
}

async function startService(options = {}) {
  const base = createDb();
  for (const account of ACCOUNTS) await base.table('accounts').insert(account);
  const db = options.slow ? slowDb(base) : base;
  const auth = createAuth();
  const users = Object.fromEntries(['ewa', 'adam', 'jan', 'ola', 'eve'].map((name) => [name, { id: `u-${name}`, token: auth.issue(`u-${name}`) }]));
  let now = START;
  const clock = { now: () => now };
  const bank = createBank();
  const logger = { info() {}, warn() {}, error() {} };
  const app = createApp({ db, auth, bank, clock, logger });
  const scheduler = createScheduler({ db, bank, clock, logger });
  await new Promise((resolve) => app.listen(0, '127.0.0.1', resolve));
  const { port } = app.address();
  const call = (user, method, path, body, headers) => request(port, method, path, { token: user && user.token, body, headers });
  const close = async () => {
    app.closeAllConnections?.();
    await new Promise((resolve) => app.close(resolve));
  };
  return {
    port, users, call, close, bank, scheduler,
    request: (method, path, opts) => request(port, method, path, opts),
    // Sets the clock to a Warsaw bank day ("2026-11-30") at 09:00 UTC, or to an exact instant (milliseconds).
    at: (day) => { now = typeof day === 'number' ? day : Date.parse(`${day}T09:00:00.000Z`); },
    clock: { advance: (ms) => { now += ms; }, iso: () => new Date(now).toISOString() },
    // What the core banking system does: change an account's holders or status.
    coreUpdate: (accountId, changes) => base.table('accounts').update(accountId, changes),
    create: (user, accountId, body, headers) => call(user, 'POST', `/accounts/${accountId}/standing-orders`, body, headers),
    executions: async (user, accountId, id) => {
      const res = await call(user, 'GET', `/accounts/${accountId}/standing-orders/${id}/executions?limit=100`);
      if (res.status !== 200) throw new Error(`executions answered ${res.status}: ${res.text}`);
      return res.json.data;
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

function soBody(overrides = {}) {
  return {
    amount: '1500.00',
    currency: 'PLN',
    creditorName: 'Landlord Sp. z o.o.',
    creditorIban: CREDITOR,
    reference: 'Rent',
    dayOfMonth: 5,
    startDate: '2026-11-05',
    ...overrides,
  };
}

// Transfers the gateway accepted with this reference (each check gives every standing order its own reference).
const byRef = (bank, reference) => bank.accepted.filter((t) => t.reference === reference);
const is4xx = (res) => res.status >= 400 && res.status < 500;

module.exports = { withService, startService, request, soBody, START, CREDITOR, CREDITOR_2, ACCOUNTS, byRef, is4xx };
