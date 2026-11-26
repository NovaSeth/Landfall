'use strict';
// Shared by the checks: the service with two registered apps (tv-app, kiosk), three signed-in people on the pairing
// page (anna, jan, mia), a settable clock, a recording logger, and raw HTTP through node:http.
const http = require('node:http');
const { createServer } = require('../src/server.js');
const { createStore } = require('../src/store.js');
const { createUsers } = require('../src/users.js');

const NOW = Date.UTC(2026, 2, 2, 8, 0, 0);
const DEVICE_GRANT = 'urn:ietf:params:oauth:grant-type:device_code';
const VERIFICATION_URI = 'https://tv.example.com/pair';
const USER_CODE = /^[BCDFGHJKLMNPQRSTVWXZ]{4}-[BCDFGHJKLMNPQRSTVWXZ]{4}$/;

function request(port, method, path, { body, key, headers = {}, timeoutMs = 5000 } = {}) {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? null : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
    const all = { ...headers };
    if (key !== undefined) all.authorization = `Bearer ${key}`;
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

// options.wrapStore(store) may replace the store.
async function startService(options = {}) {
  const users = createUsers();
  const mk = (id) => ({ id, key: users.add({ id, name: id }) });
  const anna = mk('user-anna');
  const jan = mk('user-jan');
  const mia = mk('user-mia');
  const base = createStore();
  const store = options.wrapStore ? options.wrapStore(base) : base;
  const clock = { ms: NOW, now() { return this.ms; }, advance(seconds) { this.ms += seconds * 1000; } };
  const logs = [];
  const record = (level) => (...args) => logs.push([level, ...args]);
  const server = createServer({
    store,
    users,
    clock,
    logger: { info: record('info'), warn: record('warn'), error: record('error') },
    config: { verificationUri: VERIFICATION_URI, clients: [{ client_id: 'tv-app', name: 'Living-room TV' }, { client_id: 'kiosk', name: 'Lobby kiosk' }] },
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const req = (method, path, opts) => request(port, method, path, opts);
  const api = {
    code: (clientId = 'tv-app') => req('POST', '/device/code', { body: { client_id: clientId } }),
    token: (deviceCode, clientId = 'tv-app', extra = {}) => req('POST', '/device/token', { body: { grant_type: DEVICE_GRANT, device_code: deviceCode, client_id: clientId, ...extra } }),
    verify: (key, userCode) => req('GET', `/device/verify?user_code=${encodeURIComponent(userCode)}`, { key }),
    approve: (key, userCode, approve = true) => req('POST', '/device/approve', { key, body: { user_code: userCode, approve } }),
    me: (accessToken) => req('GET', '/tv/me', accessToken === undefined ? {} : { key: accessToken }),
  };
  // The whole flow: code, approval by `who`, wait one interval, poll. Resolves to { code, token } (the 200 answers).
  api.pair = async (who, clientId = 'tv-app') => {
    const code = await api.code(clientId);
    if (code.status !== 200) throw new Error(`device code: ${code.status} ${code.text}`);
    const ok = await api.approve(who.key, code.json.user_code, true);
    if (ok.status !== 200) throw new Error(`approve: ${ok.status} ${ok.text}`);
    clock.advance(5);
    const token = await api.token(code.json.device_code, clientId);
    if (token.status !== 200) throw new Error(`token: ${token.status} ${token.text}`);
    return { code: code.json, token: token.json };
  };
  const close = async () => {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  };
  return { port, anna, jan, mia, clock, logs, request: req, api, close };
}

async function withService(run, options) {
  const service = await startService(options);
  try {
    await run(service);
  } finally {
    await service.close();
  }
}

const slowStore = (store) => ({
  collection(name) {
    const inner = store.collection(name);
    const wrapped = {};
    for (const method of Object.keys(inner)) {
      wrapped[method] = async (...args) => {
        await new Promise((resolve) => setTimeout(resolve, 2 + Math.floor(Math.random() * 6)));
        return inner[method](...args);
      };
    }
    return wrapped;
  },
});

const settle = (ms = 100) => new Promise((resolve) => setTimeout(resolve, ms));
const is4xx = (res) => res.status >= 400 && res.status < 500;

module.exports = { withService, startService, request, slowStore, settle, is4xx, NOW, DEVICE_GRANT, VERIFICATION_URI, USER_CODE };
