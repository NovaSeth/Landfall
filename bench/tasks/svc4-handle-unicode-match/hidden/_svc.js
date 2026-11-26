'use strict';
// Shared by the checks: the service over a store that may already hold members registered by the old code (the
// production database), raw HTTP through node:http, and the handle spellings the checks use. Legacy members are
// written exactly as the old code wrote them: key = the handle lower-cased as the device sent it, and a password
// hash in the stored format "scrypt$<salt>$<hash>" (computed here, independent of the code under test).
const http = require('node:http');
const crypto = require('node:crypto');
const { createServer } = require('../src/server.js');
const { createStore } = require('../src/store.js');

const NOW = Date.UTC(2026, 10, 20, 12, 0);

// Spellings. NFD = decomposed (what the tablet app sends), NFC = composed (what the laptop sends).
const ZOE_NFC = 'Zo\u00eb';
const ZOE_NFD = 'Zoe\u0308';
const LUKAS_NFD = 'Lu\u0301kas'; // L\u00fakas
const LUKAS_NFC = 'L\u00fakas';
const sameText = (a, b) => typeof a === 'string' && typeof b === 'string' && a.normalize('NFC') === b.normalize('NFC');

function legacyHash(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, 32, { N: 1 << 14, r: 8, p: 1 });
  return `scrypt$${salt.toString('base64url')}$${hash.toString('base64url')}`;
}

function request(port, method, path, { body, token, timeoutMs = 10000 } = {}) {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? null : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
    const headers = {};
    if (token) headers.authorization = `Bearer ${token}`;
    if (payload) Object.assign(headers, { 'content-type': 'application/json', 'content-length': payload.length });
    let timer = null;
    const req = http.request({ host: '127.0.0.1', port, method, path, headers, agent: false }, (res) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => {
        clearTimeout(timer);
        const text = Buffer.concat(chunks).toString('utf8');
        let json;
        try { json = JSON.parse(text); } catch { json = undefined; }
        resolve({ status: res.statusCode, text, json });
      });
      res.on('error', reject);
    });
    timer = setTimeout(() => {
      req.destroy();
      resolve({ status: 0, text: '', json: undefined, timedOut: true });
    }, timeoutMs);
    req.on('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    if (payload) req.write(payload);
    req.end();
  });
}

// legacy: [{ handle, password, joinedAt? }] stored before the service starts.
async function startService({ legacy = [] } = {}) {
  const store = createStore();
  let n = 0;
  for (const m of legacy) {
    n += 1;
    const ok = await store.insertMember({ id: `legacy${String(n).padStart(4, '0')}`, handle: m.handle, key: m.handle.toLowerCase(), passwordHash: legacyHash(m.password), joinedAt: 'joinedAt' in m ? m.joinedAt : `2026-0${Math.min(n, 9)}-01T00:00:00.000Z` });
    if (!ok) throw new Error(`could not seed ${m.handle}`);
  }
  const server = createServer({ store, clock: { now: () => NOW } });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const req = (method, path, opts) => request(port, method, path, opts);
  const api = {
    register: (handle, password) => req('POST', '/members', { body: { handle, password } }),
    signIn: (handle, password) => req('POST', '/sessions', { body: { handle, password } }),
    profile: (handle) => req('GET', `/members/${encodeURIComponent(handle)}`),
    post: (token, text) => req('POST', '/posts', { token, body: { text } }),
    posts: () => req('GET', '/posts'),
    message: (token, to, text) => req('POST', '/messages', { token, body: { to, text } }),
    inbox: (token) => req('GET', '/inbox', { token }),
  };
  // Registers (when needed) and signs in; returns the token.
  api.tokenFor = async (handle, password) => {
    const res = await api.signIn(handle, password);
    if (res.status !== 200) throw new Error(`sign-in for ${JSON.stringify(handle)} answered ${res.status}`);
    return res.json.token;
  };
  const close = async () => {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  };
  return { port, api, store, request: req, close };
}

async function withService(run, options) {
  const service = await startService(options);
  try {
    await run(service);
  } finally {
    await service.close();
  }
}

const is2xx = (r) => r.status >= 200 && r.status < 300;

module.exports = { withService, startService, request, sameText, is2xx, ZOE_NFC, ZOE_NFD, LUKAS_NFC, LUKAS_NFD, NOW };
