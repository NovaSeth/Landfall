'use strict';
// Shared by the hidden checks: the service with a fresh store, a fast fake hasher, a frozen clock and a recording
// logger, four staff accounts (two admins, support, a member), and raw HTTP requests through node:http.
const http = require('node:http');
const crypto = require('node:crypto');
const { createServer } = require('../src/server.js');
const { createStore } = require('../src/store.js');

const NOW = Date.UTC(2026, 10, 2, 9, 30);
const hex = (text) => Buffer.from(String(text), 'utf8').toString('hex');

// A fast fake with the hasher's contract: every hash differs (a random salt) and verifies only its own password.
const fakeHasher = {
  async hash(password) {
    return `fake$${crypto.randomBytes(6).toString('hex')}$${hex(password)}`;
  },
  async verify(password, hash) {
    return typeof hash === 'string' && hash.startsWith('fake$') && hash.endsWith(`$${hex(password)}`);
  },
};
const hashOf = (password, salt = crypto.randomBytes(6).toString('hex')) => `fake$${salt}$${hex(password)}`;

const iso = (ms) => new Date(ms).toISOString();
const DAY = 24 * 3600 * 1000;
let seq = 0;

// A user record as the sign-up service stores it. extra fields are kept as given.
function record(fields = {}) {
  seq += 1;
  const id = fields.id ?? `usr_${crypto.randomBytes(5).toString('hex')}`;
  const password = fields.password ?? `pw-${crypto.randomBytes(8).toString('hex')}`;
  const user = {
    id,
    email: fields.email ?? `user${seq}.${crypto.randomBytes(3).toString('hex')}@example.com`,
    name: fields.name ?? `User ${seq}`,
    locale: fields.locale ?? 'en',
    role: fields.role ?? 'member',
    status: fields.status ?? 'active',
    passwordHash: fields.passwordHash ?? hashOf(password),
    mustChangePassword: fields.mustChangePassword ?? false,
    createdAt: fields.createdAt ?? iso(NOW - 400 * DAY + seq * 60_000),
    lastLoginAt: fields.lastLoginAt ?? null,
    ...fields.extra,
  };
  return { user, password };
}

function request(port, method, path, { body, token, headers = {}, timeoutMs = 10_000 } = {}) {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? null : Buffer.isBuffer(body) ? body : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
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
      // A server may answer early (401, 413) and close before the whole body is sent.
      if (error.code === 'ECONNRESET' || error.code === 'EPIPE') resolve({ status: -1, headers: {}, text: '', json: undefined, reset: true });
      else reject(error);
    });
    if (payload) req.write(payload);
    req.end();
  });
}

// Starts the service. options.wrapStore(store) may replace the store the service sees (for example a slower one);
// options.users: more records to seed, as produced by record().
async function startService(options = {}) {
  const store = createStore();
  const staff = {
    ada: record({ name: 'Ada Admin', email: 'ada@staff.example.com', role: 'admin' }),
    alan: record({ name: 'Alan Admin', email: 'alan@staff.example.com', role: 'admin' }),
    sam: record({ name: 'Sam Support', email: 'sam@staff.example.com', role: 'support' }),
    mia: record({ name: 'Mia Member', email: 'mia@customer.example.org', role: 'member' }),
  };
  for (const { user } of [...Object.values(staff), ...(options.users ?? [])]) {
    if (!(await store.users.insert(user))) throw new Error(`could not seed ${user.id}`);
  }
  const logs = [];
  const record_ = (level) => (...args) => logs.push({ level, args });
  const logger = { info: record_('info'), warn: record_('warn'), error: record_('error'), debug: record_('debug') };
  const server = createServer({
    store: options.wrapStore ? options.wrapStore(store) : store,
    hasher: fakeHasher,
    clock: { now: () => NOW },
    logger,
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const req = (method, path, opts) => request(port, method, path, opts);
  const signIn = async (email, password) => {
    const res = await req('POST', '/sessions', { body: { email, password } });
    if (res.status !== 201 || !res.json || typeof res.json.token !== 'string' || !res.json.token) {
      throw new Error(`sign-in of ${email} answered ${res.status} ${res.text}`);
    }
    return res.json.token;
  };
  const close = async () => {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  };
  const tokens = {};
  try {
    for (const [key, { user, password }] of Object.entries(staff)) tokens[key] = await signIn(user.email, password);
  } catch (error) {
    await close(); // a service that cannot sign anyone in must not keep the check alive
    throw error;
  }
  const enc = encodeURIComponent;
  const api = {
    signIn: (email, password) => req('POST', '/sessions', { body: { email, password } }),
    signOut: (token) => req('DELETE', '/sessions/current', { token }),
    me: (token) => req('GET', '/me', { token }),
    patchMe: (token, body) => req('PATCH', '/me', { token, body }),
    changePassword: (token, body) => req('POST', '/me/password', { token, body }),
    list: (token, query = {}) => req('GET', `/admin/users${Object.keys(query).length ? `?${new URLSearchParams(query)}` : ''}`, { token }),
    patchUser: (token, id, body) => req('PATCH', `/admin/users/${enc(id)}`, { token, body }),
    suspend: (token, id) => req('POST', `/admin/users/${enc(id)}/suspend`, { token }),
    reinstate: (token, id) => req('POST', `/admin/users/${enc(id)}/reinstate`, { token }),
    resetPassword: (token, id) => req('POST', `/admin/users/${enc(id)}/reset-password`, { token }),
    bulkSuspend: (token, body) => req('POST', '/admin/users/bulk-suspend', { token, body }),
  };
  // The user object of one user, as an admin sees it in the list (found by its e-mail address).
  const lookUp = async (user) => {
    const res = await api.list(tokens.ada, { q: user.email });
    if (res.status !== 200 || !res.json || !Array.isArray(res.json.users)) throw new Error(`list answered ${res.status} ${res.text}`);
    return res.json.users.find((u) => u.id === user.id) ?? null;
  };
  return { port, store, staff, tokens, logs, request: req, api, signIn, lookUp, close };
}

async function withService(run, options) {
  const service = await startService(options);
  try {
    await run(service);
  } finally {
    await service.close();
  }
}

// A store whose every call takes a few milliseconds, as it would over a network.
function slowStore(store, ms = 5) {
  const slow = (part) => new Proxy(part, {
    get(target, key) {
      const value = target[key];
      if (typeof value !== 'function') return value;
      return async (...args) => {
        await new Promise((resolve) => setTimeout(resolve, ms));
        return value.apply(target, args);
      };
    },
  });
  return { ...store, users: slow(store.users), sessions: slow(store.sessions) };
}

const DOCUMENTED = ['id', 'email', 'name', 'locale', 'role', 'status', 'mustChangePassword', 'createdAt', 'lastLoginAt'];
// The documented fields of a user object, for comparing with what a record should show.
const shape = (u) => Object.fromEntries(DOCUMENTED.map((key) => [key, u ? u[key] : undefined]));
const expected = (user, changes = {}) => shape({ ...user, ...changes });

const is2xx = (res) => res.status >= 200 && res.status < 300;
const is4xx = (res) => res.status >= 400 && res.status < 500;
const settle = () => new Promise((resolve) => setTimeout(resolve, 30));

module.exports = { withService, startService, request, record, hashOf, fakeHasher, slowStore, shape, expected, is2xx, is4xx, settle, NOW, DAY, iso };
