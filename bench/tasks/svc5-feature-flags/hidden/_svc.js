'use strict';
// Shared by the checks: the flags service with a movable clock, people with roles in projects `shop` and `blog`,
// SDK keys, and raw HTTP requests through node:http.
//
//   ola    shop: editor, blog: viewer
//   piotr  shop: viewer
//   kasia  blog: editor
//   nobody (no project)
const http = require('node:http');
const { createServer } = require('../src/server.js');
const { createStore } = require('../src/store.js');
const { createAuth } = require('../src/auth.js');

const START = Date.UTC(2026, 4, 4, 8, 0, 0); // 2026-05-04T08:00:00.000Z

function request(port, method, path, { token, body, raw, timeoutMs = 5000 } = {}) {
  return new Promise((resolve, reject) => {
    const payload = raw !== undefined ? Buffer.from(raw) : body === undefined ? null : Buffer.from(JSON.stringify(body));
    const headers = {};
    if (token !== undefined) headers.authorization = `Bearer ${token}`;
    if (payload) Object.assign(headers, { 'content-type': 'application/json', 'content-length': payload.length });
    const req = http.request({ host: '127.0.0.1', port, method, path, headers, agent: false }, (res) => {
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
    const timer = setTimeout(() => { req.destroy(); resolve({ status: 0, text: '', json: undefined, timedOut: true }); }, timeoutMs);
    req.on('error', (e) => { clearTimeout(timer); reject(e); });
    if (payload) req.write(payload);
    req.end();
  });
}

const slow = (store, ms = 5) => new Proxy(store, {
  get(target, key) {
    const value = target[key];
    if (typeof value !== 'function') return value;
    return async (...args) => {
      await new Promise((r) => setTimeout(r, ms));
      return value.apply(target, args);
    };
  },
});

function tokens(auth) {
  return {
    ola: auth.issueUser('u-ola', { shop: 'editor', blog: 'viewer' }),
    piotr: auth.issueUser('u-piotr', { shop: 'viewer' }),
    kasia: auth.issueUser('u-kasia', { blog: 'editor' }),
    nobody: auth.issueUser('u-nobody', {}),
    shopProd: auth.issueSdkKey('shop', 'prod'),
    shopDev: auth.issueSdkKey('shop', 'dev'),
    blogProd: auth.issueSdkKey('blog', 'prod'),
  };
}

async function startService({ wrapStore } = {}) {
  let now = START;
  const clock = { now: () => now };
  const auth = createAuth();
  const store = wrapStore ? wrapStore(createStore()) : createStore();
  const logs = [];
  const logger = { info: (...a) => logs.push(['info', ...a]), warn: (...a) => logs.push(['warn', ...a]), error: (...a) => logs.push(['error', ...a]) };
  const server = createServer({ store, auth, clock, logger });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address();
  const t = tokens(auth);
  const req = (method, path, opts) => request(port, method, path, opts);
  const base = (project, key) => `/projects/${project}/flags${key === undefined ? '' : `/${encodeURIComponent(key)}`}`;
  const api = {
    put: (who, project, key, body) => req('PUT', base(project, key), { token: t[who], body }),
    patch: (who, project, key, body) => req('PATCH', base(project, key), { token: t[who], body }),
    archive: (who, project, key) => req('POST', `${base(project, key)}/archive`, { token: t[who] }),
    get: (who, project, key) => req('GET', base(project, key), { token: t[who] }),
    list: (who, project) => req('GET', base(project), { token: t[who] }),
    audit: (who, project) => req('GET', `/projects/${project}/audit`, { token: t[who] }),
    sdk: (who, project, user) => req('GET', `/sdk/${project}/flags${user === undefined ? '' : `?user=${encodeURIComponent(user)}`}`, { token: t[who] }),
  };
  const close = async () => {
    server.closeAllConnections?.();
    await new Promise((r) => server.close(r));
  };
  return { port, t, logs, req, api, close, advance: (ms) => { now += ms; }, iso: () => new Date(now).toISOString() };
}

async function withService(run, options) {
  const service = await startService(options);
  try {
    await run(service);
  } finally {
    await service.close();
  }
}

const is2xx = (res) => res.status >= 200 && res.status < 300;
const is4xx = (res) => res.status >= 400 && res.status < 500;
const err = (res) => [res.status, res.json && res.json.error];

module.exports = { withService, startService, request, slow, tokens, START, is2xx, is4xx, err };
