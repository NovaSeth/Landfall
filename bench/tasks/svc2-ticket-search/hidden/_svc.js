'use strict';
// Shared by the hidden checks: the service with two tenants and five users (fresh random API keys per run), a clock
// that moves one second forward on every reading (so every change has its own updatedAt), counting ticket ids, and
// raw HTTP requests through node:http. Query values are sent with encodeURIComponent, as a correct client sends them.
const http = require('node:http');
const { createServer } = require('../src/server.js');
const { createStore } = require('../src/store.js');
const { createApiKeys } = require('../src/api-keys.js');

const START = Date.UTC(2026, 10, 2, 9, 30);

const USERS = {
  ada: { userId: 'u-ada', tenantId: 'acme', role: 'agent' },
  cy: { userId: 'u-cy', tenantId: 'acme', role: 'customer' },
  cora: { userId: 'u-cora', tenantId: 'acme', role: 'customer' },
  gil: { userId: 'u-gil', tenantId: 'globex', role: 'agent' },
  gus: { userId: 'u-gus', tenantId: 'globex', role: 'customer' },
};

function request(port, method, path, { body, key, headers = {}, timeoutMs = 10000 } = {}) {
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

const enc = encodeURIComponent;

// The client side of the API for one port and a set of keys.
function client(port, keys) {
  const req = (method, path, opts) => request(port, method, path, opts);
  const key = (user) => (typeof user === 'string' && keys[user] ? keys[user] : user);
  return {
    request: req,
    create: (user, body) => req('POST', '/tickets', { key: key(user), body }),
    get: (user, id) => req('GET', `/tickets/${enc(id)}`, { key: key(user) }),
    patch: (user, id, body) => req('PATCH', `/tickets/${enc(id)}`, { key: key(user), body }),
    remove: (user, id) => req('DELETE', `/tickets/${enc(id)}`, { key: key(user) }),
    search: (user, q, { page, size, timeoutMs } = {}) => {
      let path = `/search?q=${enc(q)}`;
      if (page !== undefined) path += `&page=${enc(page)}`;
      if (size !== undefined) path += `&size=${enc(size)}`;
      return req('GET', path, { key: key(user), timeoutMs });
    },
    suggest: (user, prefix) => req('GET', `/search/suggest?prefix=${enc(prefix)}`, { key: key(user) }),
  };
}

async function startService() {
  const apiKeys = createApiKeys();
  const keys = {};
  for (const [name, who] of Object.entries(USERS)) keys[name] = apiKeys.issue(who);
  let time = START;
  let n = 0;
  const server = createServer({
    store: createStore(),
    apiKeys,
    clock: { now: () => (time += 1000) },
    ids: { next: () => `tk-${(n += 1)}` },
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const close = async () => {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  };
  return { port, keys, users: USERS, close, ...client(port, keys) };
}

async function withService(run) {
  const service = await startService();
  try {
    await run(service);
  } finally {
    await service.close();
  }
}

// Creates a ticket and returns its id, failing loudly when the service does not answer 201.
async function make(api, user, body) {
  const res = await api.create(user, body);
  if (res.status !== 201 || !res.json || typeof res.json.id !== 'string') {
    throw new Error(`POST /tickets answered ${res.status}: ${res.text.slice(0, 200)}`);
  }
  return res.json.id;
}

// HTML character references decoded in one pass (numeric ones and the five named ones an escaping function
// produces), so that a check can compare what a browser shows whichever characters the service chose to escape.
const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
function htmlDecode(text) {
  return String(text).replace(/&(?:#x([0-9a-f]+)|#(\d+)|(amp|lt|gt|quot|apos));/gi, (_, hex, dec, name) => {
    if (name) return NAMED[name.toLowerCase()];
    const code = hex ? parseInt(hex, 16) : Number(dec);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
  });
}
const stripMarks = (html) => String(html).split('<mark>').join('').split('</mark>').join('');
// The text a snippet shows: mark tags removed, character references decoded.
const snippetText = (html) => htmlDecode(stripMarks(html));
// The texts inside <mark>...</mark>, decoded.
const markedOf = (html) => [...String(html).matchAll(/<mark>(.*?)<\/mark>/g)].map((m) => htmlDecode(m[1]));

const ids = (res) => (res.json?.hits ?? []).map((h) => h.id);
const is4xx = (res) => res.status >= 400 && res.status < 500;

module.exports = { withService, startService, client, request, make, USERS, START, htmlDecode, stripMarks, snippetText, markedOf, ids, is4xx };
