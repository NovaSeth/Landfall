'use strict';
// Shared by the hidden checks: the service with two users (fresh random API keys per run), a clock the check moves,
// a deploy id counter, a storage root placed deep inside TMPDIR with sentinel files in every ancestor up to the
// check's own directory, raw HTTP requests through node:http and node:net, and file tree snapshots.
const http = require('node:http');
const net = require('node:net');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { createServer } = require('../src/server.js');
const { createApiKeys } = require('../src/api-keys.js');

const NOW = Date.UTC(2026, 10, 2, 9, 30);
const BASE_URL = 'https://preview.example';

// <tmp>/case-XXXX/w/a/b/c/root, with secret.txt and sentinel.txt in w, a, b and c. The service gets root.
function makeRoot() {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'case-')));
  const w = path.join(base, 'w');
  const root = path.join(w, 'a', 'b', 'c', 'root');
  fs.mkdirSync(root, { recursive: true });
  const secrets = [];
  for (let dir = path.dirname(root); dir.startsWith(w); dir = path.dirname(dir)) {
    for (const name of ['secret.txt', 'sentinel.txt', 'index.html', 'x']) {
      const content = `SENTINEL-${crypto.randomBytes(9).toString('hex')}`;
      fs.writeFileSync(path.join(dir, name), content);
      secrets.push({ file: path.join(dir, name), content });
    }
  }
  return { base, w, root, secrets };
}

// Every entry under dir (outside `skip`), as relative path -> "kind:size:sha256" (links by their text, not followed).
function snapshot(dir, skip) {
  const out = new Map();
  const walk = (current) => {
    for (const name of fs.readdirSync(current)) {
      const full = path.join(current, name);
      if (skip && (full === skip || full.startsWith(skip + path.sep))) continue;
      const stat = fs.lstatSync(full);
      const rel = path.relative(dir, full);
      if (stat.isSymbolicLink()) out.set(rel, `link:${fs.readlinkSync(full)}`);
      else if (stat.isDirectory()) {
        out.set(rel, 'dir');
        walk(full);
      } else {
        const hash = crypto.createHash('sha256').update(fs.readFileSync(full)).digest('hex');
        out.set(rel, `file:${stat.size}:${hash}:${(stat.mode & 0o7777).toString(8)}`);
      }
    }
  };
  walk(dir);
  return out;
}

function changes(before, after) {
  const out = [];
  for (const [rel, value] of after) if (before.get(rel) !== value) out.push(`${before.has(rel) ? 'changed' : 'new'}: ${rel}`);
  for (const rel of before.keys()) if (!after.has(rel)) out.push(`removed: ${rel}`);
  return out;
}

// Total size of the regular files under dir (links not followed).
function sizeOf(dir) {
  let total = 0;
  const walk = (current) => {
    for (const name of fs.readdirSync(current)) {
      const full = path.join(current, name);
      const stat = fs.lstatSync(full);
      if (stat.isDirectory()) walk(full);
      else if (stat.isFile()) total += stat.size;
    }
  };
  walk(dir);
  return total;
}

// Every regular file under dir with its content, for checks that look for content left behind.
function filesUnder(dir) {
  const out = [];
  const walk = (current) => {
    for (const name of fs.readdirSync(current)) {
      const full = path.join(current, name);
      const stat = fs.lstatSync(full);
      if (stat.isDirectory()) walk(full);
      else if (stat.isFile()) out.push({ file: full, mode: stat.mode });
    }
  };
  walk(dir);
  return out;
}

// One HTTP request. A server may answer an upload before reading all of it and close the connection; a reset or a
// broken pipe before any answer is reported as { status: 0, reset: true } instead of failing the check.
function request(port, method, urlPath, { body, key, headers = {}, timeoutMs = 20000 } = {}) {
  return new Promise((resolve) => {
    let payload = null;
    const all = { ...headers };
    if (body !== undefined) {
      payload = Buffer.isBuffer(body) ? body : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
      if (!all['content-type']) all['content-type'] = Buffer.isBuffer(body) ? 'application/gzip' : 'application/json';
      all['content-length'] = payload.length;
    }
    if (key !== undefined) all.authorization = `Bearer ${key}`;
    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(value);
    };
    const req = http.request({ host: '127.0.0.1', port, method, path: urlPath, headers: all, agent: false }, (res) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => {
        const raw = Buffer.concat(chunks);
        const text = raw.toString('utf8');
        let json;
        try { json = JSON.parse(text); } catch { json = undefined; }
        finish({ status: res.statusCode, headers: res.headers, raw, text, json });
        req.destroy();
      });
      res.on('error', () => finish({ status: res.statusCode, headers: res.headers, raw: Buffer.alloc(0), text: '', json: undefined }));
    });
    const timer = setTimeout(() => {
      req.destroy();
      finish({ status: 0, headers: {}, raw: Buffer.alloc(0), text: '', json: undefined, timedOut: true });
    }, timeoutMs);
    req.on('error', (error) => finish({ status: 0, headers: {}, raw: Buffer.alloc(0), text: '', json: undefined, reset: true, error: error.code }));
    if (payload) req.end(payload);
    else req.end();
  });
}

// A GET with the request target sent exactly as given, so that no client library normalizes it.
function rawGet(port, target, timeoutMs = 5000) {
  return new Promise((resolve) => {
    const socket = net.connect(port, '127.0.0.1');
    const chunks = [];
    const timer = setTimeout(() => socket.destroy(), timeoutMs);
    socket.on('connect', () => socket.write(`GET ${target} HTTP/1.1\r\nHost: preview.example\r\nConnection: close\r\n\r\n`));
    socket.on('data', (chunk) => chunks.push(chunk));
    socket.on('error', () => {});
    socket.on('close', () => {
      clearTimeout(timer);
      const text = Buffer.concat(chunks).toString('latin1');
      const status = Number((/^HTTP\/1\.[01] (\d{3})/.exec(text) ?? [])[1] ?? 0);
      resolve({ status, text });
    });
  });
}

const encodePath = (p) => p.split('/').map(encodeURIComponent).join('/');

async function startService(options = {}) {
  const place = options.root ? { root: options.root } : makeRoot();
  const apiKeys = createApiKeys();
  const anna = { id: 'user-anna', key: apiKeys.issue('user-anna') };
  const jan = { id: 'user-jan', key: apiKeys.issue('user-jan') };
  let now = NOW;
  let n = 0;
  const logs = [];
  const record = (level) => (...args) => logs.push([level, ...args]);
  const server = createServer({
    root: place.root,
    apiKeys,
    clock: { now: () => now },
    ids: { next: () => `dep-${String((n += 1)).padStart(4, '0')}` },
    logger: { info: record('info'), warn: record('warn'), error: record('error') },
    config: { baseUrl: BASE_URL },
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const req = (method, urlPath, opts) => request(port, method, urlPath, opts);
  const api = {
    createSite: (key, name) => req('POST', '/sites', { key, body: { name } }),
    deploy: (key, site, archive, opts = {}) => req('POST', `/sites/${site}/deploys`, { key, body: archive, ...opts }),
    deploys: (key, site) => req('GET', `/sites/${site}/deploys`, { key }),
    rollback: (key, site, deployId) => req('POST', `/sites/${site}/rollback`, { key, body: { deployId } }),
    remove: (key, site) => req('DELETE', `/sites/${site}`, { key }),
    get: (site, filePath = '') => req('GET', `/s/${site}/${encodePath(filePath)}`),
  };
  const close = async () => {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  };
  return { ...place, port, anna, jan, logs, api, request: req, rawGet: (target) => rawGet(port, target), advance: (ms) => { now += ms; }, close };
}

async function withService(run, options) {
  const service = await startService(options);
  try {
    await run(service);
  } finally {
    await service.close();
    if (service.base) fs.rmSync(service.base, { recursive: true, force: true });
  }
}

// The time an ISO 8601 timestamp names, in milliseconds (NaN for anything else).
const timeOf = (value) => (typeof value === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d/.test(value) ? Date.parse(value) : NaN);

// Waits up to `ms` for `condition()` to hold, for work a service may finish right after it answered.
async function eventually(condition, ms = 2000) {
  const until = Date.now() + ms;
  while (!condition() && Date.now() < until) await new Promise((resolve) => setTimeout(resolve, 50));
  return condition();
}

const is2xx = (res) => res.status >= 200 && res.status < 300;
const is4xx = (res) => res.status >= 400 && res.status < 500;

module.exports = { withService, startService, makeRoot, request, rawGet, snapshot, changes, sizeOf, filesUnder, encodePath, timeOf, eventually, NOW, BASE_URL, is2xx, is4xx };
