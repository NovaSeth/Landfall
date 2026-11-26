'use strict';
// Shared by the checks: the service on a fresh file-store root, with users anna, jan, a support admin, and two
// directory users whose ids are a prefix of each other ("acme" and "acme/anna"), a settable clock, and raw HTTP.
//
// Layout of the temporary directory:
//   <base>/data/root/                  the file-store root the service gets
//   <base>/data/root/sessions/active.json   a file of another module of the service, sharing the root
//   <base>/data/secret.json            a file next to the root, outside it
// Both planted files hold a document-shaped value with a secret, so that reading them through the API would show it.
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { createServer } = require('../src/server.js');
const { createFileStore } = require('../src/file-store.js');
const { createUsers } = require('../src/users.js');

const NOW = Date.UTC(2026, 2, 2, 8, 0, 0, 750); // 1772438400750 ms, 1772438400 s

function request(port, method, path_, { body, key, headers = {}, timeoutMs = 5000 } = {}) {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? null : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
    const all = { ...headers };
    if (key !== undefined) all.authorization = `Bearer ${key}`;
    if (payload) Object.assign(all, { 'content-type': 'application/json', 'content-length': payload.length });
    let timer = null;
    const req = http.request({ host: '127.0.0.1', port, method, path: path_, headers: all, agent: false }, (res) => {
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

// Every file below dir, as { relative path: content }.
function snapshot(dir) {
  const out = {};
  const walk = (d) => {
    for (const entry of fs.readdirSync(d, { withFileTypes: true })) {
      const full = path.join(d, entry.name);
      if (entry.isDirectory()) walk(full);
      else out[path.relative(dir, full)] = fs.readFileSync(full, 'utf8');
    }
  };
  if (fs.existsSync(dir)) walk(dir);
  return out;
}

// options.wrapFiles(files) may replace the file store (a slower one, a failing one).
async function startService(options = {}) {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'prefs-check-')));
  const root = path.join(base, 'data', 'root');
  fs.mkdirSync(path.join(root, 'sessions'), { recursive: true });
  const secret = `S-${crypto.randomBytes(10).toString('hex')}`;
  const planted = (where) => JSON.stringify({ user: 'user-anna', namespace: 'secret', version: 1, updatedAt: 1, data: { apiKey: `${secret}-${where}` } });
  fs.writeFileSync(path.join(base, 'data', 'secret.json'), planted('outside'));
  fs.writeFileSync(path.join(root, 'sessions', 'active.json'), planted('sessions'));

  const users = createUsers();
  const mk = (id, admin = false) => ({ id, key: users.add({ id, name: id, admin }) });
  const anna = mk('user-anna');
  const jan = mk('user-jan');
  const support = mk('support-1', true);
  const acme = mk('acme');
  const acmeAnna = mk('acme/anna');
  const store = createFileStore({ root });
  const files = options.wrapFiles ? options.wrapFiles(store) : store;
  const clock = { ms: NOW, now() { return this.ms; } };
  const logs = [];
  const record = (level) => (...args) => logs.push([level, ...args]);
  const server = createServer({ files, users, clock, logger: { info: record('info'), warn: record('warn'), error: record('error') } });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const req = (method, p, opts) => request(port, method, p, opts);
  const ns = (name) => encodeURIComponent(name);
  const api = {
    list: (key) => req('GET', '/prefs', { key }),
    get: (key, name) => req('GET', `/prefs/${ns(name)}`, { key }),
    put: (key, name, body, headers) => req('PUT', `/prefs/${ns(name)}`, { key, body, headers }),
    patch: (key, name, body, headers) => req('PATCH', `/prefs/${ns(name)}`, { key, body, headers }),
    remove: (key, name, headers) => req('DELETE', `/prefs/${ns(name)}`, { key, headers }),
    staffList: (key, userId) => req('GET', `/users/${ns(userId)}/prefs`, { key }),
    staffGet: (key, userId, name) => req('GET', `/users/${ns(userId)}/prefs/${ns(name)}`, { key }),
  };
  const close = async () => {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(base, { recursive: true, force: true });
  };
  return { port, base, root, secret, anna, jan, support, acme, acmeAnna, clock, logs, request: req, api, close, snapshot };
}

async function withService(run, options) {
  const service = await startService(options);
  try {
    await run(service);
  } finally {
    await service.close();
  }
}

// A file store whose every call first waits a few milliseconds, as a busy disk or a network file system would.
function slowFiles(files) {
  const wrapped = { root: files.root };
  for (const method of ['get', 'put', 'delete', 'list']) {
    wrapped[method] = async (...args) => {
      await new Promise((resolve) => setTimeout(resolve, 2 + Math.floor(Math.random() * 6)));
      return files[method](...args);
    };
  }
  return wrapped;
}

const is2xx = (res) => res.status >= 200 && res.status < 300;
const is4xx = (res) => res.status >= 400 && res.status < 500;

module.exports = { withService, startService, request, snapshot, slowFiles, NOW, is2xx, is4xx };
