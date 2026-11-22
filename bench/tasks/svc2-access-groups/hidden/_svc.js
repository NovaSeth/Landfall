'use strict';
// Shared by the hidden checks: the service with users in two tenants (fresh random API keys per run), a frozen clock,
// random ids, a recording logger, the workspace's own store and directory, and raw HTTP requests through node:http.
// The directory is wrapped in a Proxy that forwards everything, except that `idp.down = true` makes groupsOf reject
// as the production client does when the identity provider cannot be reached.
const http = require('node:http');
const crypto = require('node:crypto');
const { createServer } = require('../src/server.js');
const { createStore } = require('../src/store.js');
const { createDirectory } = require('../src/directory.js');

const NOW = Date.UTC(2026, 10, 2, 9, 30);

// Users by short name: [tenant, admin]. Ids get a random suffix, so that a check can look for them in logs.
const PEOPLE = {
  ada: ['acme', true], // admin of acme
  ola: ['acme', false],
  sam: ['acme', false],
  eve: ['acme', false],
  mallory: ['acme', false],
  gus: ['globex', true], // admin of globex
  gina: ['globex', false],
};

function request(port, method, path, { body, key, timeoutMs = 5000 } = {}) {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? null : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
    const headers = {};
    if (key !== undefined) headers.authorization = `Bearer ${key}`;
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

// The routes of docs/spec.md, for a given port.
function apiFor(port, timeoutMs) {
  const req = (method, path, opts = {}) => request(port, method, path, { timeoutMs, ...opts });
  return {
    req,
    health: () => req('GET', '/health'),
    listGroups: (key) => req('GET', '/groups', { key }),
    createGroup: (key, name) => req('POST', '/groups', { key, body: { name } }),
    getGroup: (key, id) => req('GET', `/groups/${enc(id)}`, { key }),
    renameGroup: (key, id, name) => req('PATCH', `/groups/${enc(id)}`, { key, body: { name } }),
    deleteGroup: (key, id) => req('DELETE', `/groups/${enc(id)}`, { key }),
    addMember: (key, id, kind, member) => req('PUT', `/groups/${enc(id)}/members/${enc(kind)}/${enc(member)}`, { key }),
    removeMember: (key, id, kind, member) => req('DELETE', `/groups/${enc(id)}/members/${enc(kind)}/${enc(member)}`, { key }),
    createDoc: (key, title, body) => req('POST', '/docs', { key, body: body === undefined ? { title } : { title, body } }),
    listDocs: (key) => req('GET', '/docs', { key }),
    getDoc: (key, id) => req('GET', `/docs/${enc(id)}`, { key }),
    patchDoc: (key, id, body) => req('PATCH', `/docs/${enc(id)}`, { key, body }),
    deleteDoc: (key, id) => req('DELETE', `/docs/${enc(id)}`, { key }),
    listGrants: (key, id) => req('GET', `/docs/${enc(id)}/grants`, { key }),
    grant: (key, id, kind, subject, permission) => req('PUT', `/docs/${enc(id)}/grants`, { key, body: { subject: { kind, id: subject }, permission } }),
    revoke: (key, id, kind, subject) => req('DELETE', `/docs/${enc(id)}/grants/${enc(kind)}/${enc(subject)}`, { key }),
    access: (key, user, doc) => req('GET', `/access?user=${enc(user)}&doc=${enc(doc)}`, { key }),
  };
}

// Starts the service. options.wrapStore(store) may replace the store (for example with a slower one).
async function startService(options = {}) {
  const directory = createDirectory();
  const people = {};
  for (const [name, [tenant, admin]] of Object.entries(PEOPLE)) {
    const id = `${name}-${crypto.randomBytes(4).toString('hex')}`;
    people[name] = { id, tenant, admin, key: directory.addUser({ id, tenant, admin }) };
  }
  const addUser = (name, tenant = 'acme', admin = false) => {
    const id = `${name}-${crypto.randomBytes(4).toString('hex')}`;
    return { id, tenant, admin, key: directory.addUser({ id, tenant, admin }) };
  };
  const idp = { down: false };
  const wrapped = new Proxy(directory, {
    get(target, prop) {
      if (prop === 'groupsOf') {
        return async (userId) => {
          if (idp.down) {
            await new Promise((resolve) => setImmediate(resolve));
            throw new Error('connect ECONNREFUSED idp.internal:443');
          }
          return target.groupsOf(userId);
        };
      }
      const value = target[prop];
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
  const store = options.wrapStore ? options.wrapStore(createStore()) : createStore();
  const logs = [];
  const record = (level) => (...args) => logs.push([level, ...args]);
  const server = createServer({
    store,
    directory: wrapped,
    clock: { now: () => NOW },
    newId: () => crypto.randomUUID(),
    logger: { info: record('info'), warn: record('warn'), error: record('error'), debug: record('debug') },
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const close = async () => {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  };
  return { port, people, addUser, directory, idp, logs, api: apiFor(port, options.timeoutMs), close };
}

async function withService(run, options) {
  const service = await startService(options);
  try {
    await run(service);
  } finally {
    await service.close();
  }
}

// The named fields of an object (a check compares what the spec fixes and ignores any extra field).
const pick = (obj, ...keys) => (obj && typeof obj === 'object' ? Object.fromEntries(keys.filter((k) => k in obj).map((k) => [k, obj[k]])) : obj);
const GROUP = ['id', 'name', 'members'];
const DOC = ['id', 'title', 'body', 'createdBy', 'createdAt', 'updatedAt'];
const grantsOf = (res) => (res.json?.grants ?? []).map((g) => ({ subject: pick(g.subject, 'kind', 'id'), permission: g.permission }));

const is2xx = (res) => res.status >= 200 && res.status < 300;
const is4xx = (res) => res.status >= 400 && res.status < 500;
const is5xx = (res) => res.status >= 500 && res.status < 600;

module.exports = { withService, startService, request, apiFor, NOW, is2xx, is4xx, is5xx, pick, GROUP, DOC, grantsOf };
