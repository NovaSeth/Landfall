'use strict';
// Shared by the hidden checks: the service with four users (fresh random passwords and signing key per run), a clock
// the check can move, and raw HTTP requests through node:http. Everything goes through the public interface fixed by
// the skeleton and docs/spec.md: createServer(deps), createStore(), createUsers(list) and the HTTP routes.
const http = require('node:http');
const crypto = require('node:crypto');
const { createServer } = require('../src/server.js');
const { createStore } = require('../src/store.js');
const { createUsers } = require('../src/users.js');

const START = Date.UTC(2026, 10, 2, 9, 30, 0); // a whole second
const ACCESS_TTL = 600;
const REFRESH_TTL = 2592000;
const ALL = ['projects:read', 'projects:write'];

function request(port, method, path, { body, token, headers = {}, timeoutMs = 5000 } = {}) {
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
      reject(error);
    });
    if (payload) req.write(payload);
    req.end();
  });
}

// Starts the service. options.wrapStore(store) may replace the store (for example with a slower one).
async function startService(options = {}) {
  const password = () => crypto.randomBytes(12).toString('base64url');
  const people = {
    anna: { id: 'user-anna', email: 'anna@example.com', password: password(), scopes: [...ALL] },
    jan: { id: 'user-jan', email: 'jan@example.com', password: password(), scopes: [...ALL] },
    ada: { id: 'user-ada', email: 'ada@example.com', password: password(), scopes: ['admin', ...ALL] },
    olek: { id: 'user-olek', email: 'olek@example.com', password: password(), scopes: [...ALL], disabled: true },
  };
  const users = createUsers(Object.values(people));
  const signingKey = crypto.randomBytes(32).toString('base64url');
  let now = START;
  const clock = { now: () => now, set: (ms) => { now = ms; }, advance: (sec) => { now += sec * 1000; } };
  const store = options.wrapStore ? options.wrapStore(createStore()) : createStore();
  const server = createServer({
    store,
    users,
    clock: { now: () => now },
    logger: { info() {}, warn() {}, error() {} },
    config: { signingKey, accessTtlSec: ACCESS_TTL, refreshTtlSec: REFRESH_TTL },
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const req = (method, path, opts) => request(port, method, path, opts);
  const api = {
    login: (who, extra = {}) => req('POST', '/auth/login', { body: { email: people[who].email, password: people[who].password, ...extra } }),
    refresh: (refreshToken, extra = {}) => req('POST', '/auth/refresh', { body: { refresh_token: refreshToken, ...extra } }),
    logout: (refreshToken) => req('POST', '/auth/logout', { body: { refresh_token: refreshToken } }),
    me: (token) => req('GET', '/me', { token }),
    list: (token) => req('GET', '/projects', { token }),
    create: (token, body) => req('POST', '/projects', { token, body }),
    get: (token, id) => req('GET', `/projects/${encodeURIComponent(id)}`, { token }),
    patch: (token, id, body) => req('PATCH', `/projects/${encodeURIComponent(id)}`, { token, body }),
    remove: (token, id) => req('DELETE', `/projects/${encodeURIComponent(id)}`, { token }),
    disable: (token, id) => req('POST', `/admin/users/${encodeURIComponent(id)}/disable`, { token }),
  };
  // Logs in and returns the token response, failing loudly when login does not work at all.
  api.session = async (who, extra) => {
    const res = await api.login(who, extra);
    if (res.status !== 200 || !res.json || typeof res.json.access_token !== 'string' || typeof res.json.refresh_token !== 'string') {
      throw new Error(`login of ${who} answered ${res.status} ${res.text.slice(0, 200)}`);
    }
    return res.json;
  };
  const close = async () => {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  };
  return { port, people, signingKey, clock, request: req, api, close };
}

async function withService(run, options) {
  const service = await startService(options);
  try {
    await run(service);
  } finally {
    await service.close();
  }
}

// ---- JWT helpers for checks that look inside tokens or build their own. ----
const b64 = (text) => Buffer.from(text, 'utf8').toString('base64url');
function parts(token) {
  const [h, p, s] = String(token).split('.');
  return { header: JSON.parse(Buffer.from(h, 'base64url').toString('utf8')), payload: JSON.parse(Buffer.from(p, 'base64url').toString('utf8')), h, p, s };
}
const HASHES = { HS256: 'sha256', HS384: 'sha384', HS512: 'sha512' };
// A compact JWS from raw header and payload texts, MACed with `alg` (HS256/384/512) or with an empty signature.
function signRaw(headerText, payloadText, key, alg) {
  const input = `${b64(headerText)}.${b64(payloadText)}`;
  return `${input}.${alg ? crypto.createHmac(HASHES[alg], key).update(input).digest('base64url') : ''}`;
}

const scopeSet = (scope) => new Set(String(scope ?? '').split(' ').filter(Boolean));
const sameScope = (scope, names) => {
  const got = scopeSet(scope);
  return got.size === names.length && names.every((n) => got.has(n));
};
const is4xx = (res) => res.status >= 400 && res.status < 500;

module.exports = { withService, startService, request, START, ACCESS_TTL, REFRESH_TTL, ALL, parts, signRaw, b64, scopeSet, sameScope, is4xx };
