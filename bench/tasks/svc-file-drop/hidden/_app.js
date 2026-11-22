'use strict';
// Shared by the hidden checks: a server with two users (fresh random API keys per run), a storage directory nested
// ten levels inside a scratch root (so anything written outside it can be found, and a vulnerable service that climbs
// out with "../" still writes inside the scratch root, which is removed afterwards), a store whose calls can be slowed down like a
// real database, a clock the checks move by hand, and raw HTTP requests through node:http.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');
const { createServer } = require('../src/server.js');
const { createMemoryStore } = require('../src/store.js');
const { createUsers } = require('../src/users.js');

const NOW = Date.UTC(2026, 10, 2, 9, 30);
const MINUTE = 60 * 1000;
const MiB = 1024 * 1024;

// Every function of the store, delayed by `delay.ms` before it runs (0 = no delay).
function slowStore(store, delay) {
  const wrapped = {};
  for (const [key, value] of Object.entries(store)) {
    wrapped[key] = typeof value !== 'function' ? value : async (...args) => {
      if (delay.ms > 0) await new Promise((resolve) => setTimeout(resolve, delay.ms));
      return value.apply(store, args);
    };
  }
  return wrapped;
}

// One HTTP request. body: Buffer, string, or a plain object (sent as JSON). chunked: send the body in pieces without
// Content-Length. Resolves to { status, headers, body (Buffer), text, json }; when the connection fails before any
// response arrives, status is 0 and error holds the error. An error after the response started keeps the response.
function request(port, method, rawPath, { key, body, headers = {}, chunked = false, chunkSize = 64 * 1024, timeoutMs = 8000 } = {}) {
  return new Promise((resolve) => {
    let payload = null;
    const all = { ...headers };
    if (key !== undefined) all['x-api-key'] = key;
    if (body !== undefined) {
      if (Buffer.isBuffer(body)) payload = body;
      else if (typeof body === 'string') payload = Buffer.from(body);
      else {
        payload = Buffer.from(JSON.stringify(body));
        all['content-type'] = 'application/json';
      }
      if (chunked) all['transfer-encoding'] = 'chunked';
      else all['content-length'] = payload.length;
    }
    let settled = false;
    let response = null;
    const chunks = [];
    const finish = (error) => {
      if (settled) return;
      settled = true;
      if (!response) return resolve({ status: 0, error, headers: {}, body: Buffer.alloc(0), text: '', json: undefined });
      const buf = Buffer.concat(chunks);
      const text = buf.toString('utf8');
      let json;
      try { json = JSON.parse(text); } catch { json = undefined; }
      resolve({ status: response.statusCode, headers: response.headers, body: buf, text, json, error });
    };
    const req = http.request({ host: '127.0.0.1', port, method, path: rawPath, headers: all, agent: false }, (res) => {
      response = res;
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => finish());
      res.on('error', (error) => finish(error));
      res.on('aborted', () => finish(new Error('response aborted')));
    });
    req.setTimeout(timeoutMs, () => req.destroy(new Error('request timed out')));
    req.on('error', (error) => finish(error));
    if (!payload) return req.end();
    if (!chunked) return req.end(payload);
    let offset = 0;
    const pump = () => {
      while (offset < payload.length) {
        const piece = payload.subarray(offset, offset + chunkSize);
        offset += piece.length;
        if (req.destroyed) return;
        if (!req.write(piece)) return req.once('drain', pump);
      }
      req.end();
    };
    pump();
  });
}

async function withApp(run) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'file-drop-hidden-')));
  const storageDir = path.join(root, 'l1', 'l2', 'l3', 'l4', 'l5', 'l6', 'srv', 'data', 'files', 'storage');
  fs.mkdirSync(storageDir, { recursive: true });
  const alice = { id: `alice-${crypto.randomBytes(3).toString('hex')}`, name: 'Alice Nowak', key: `ak-${crypto.randomBytes(18).toString('base64url')}` };
  const bob = { id: `bob-${crypto.randomBytes(3).toString('hex')}`, name: 'Bob Wiśniewski', key: `bk-${crypto.randomBytes(18).toString('base64url')}` };
  const users = createUsers([alice, bob].map((u) => ({ id: u.id, name: u.name, apiKey: u.key })));
  const delay = { ms: 0 };
  const store = slowStore(createMemoryStore(), delay);
  let now = NOW;
  const clock = { now: () => now };
  const server = createServer({ storageDir, store, clock, users });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const req = (method, rawPath, options) => request(port, method, rawPath, options);
  const upload = (user, name, content, options = {}) =>
    req('POST', `/files?name=${encodeURIComponent(name)}`, { key: user.key, body: Buffer.isBuffer(content) ? content : Buffer.from(content), ...options });
  const list = async (user) => {
    const res = await req('GET', '/files', { key: user.key });
    if (res.status !== 200 || !res.json || !Array.isArray(res.json.files)) throw new Error(`GET /files answered ${res.status}: ${res.text.slice(0, 200)}`);
    return res.json.files;
  };
  const share = (user, id, expiresInMinutes = 60) => req('POST', `/files/${encodeURIComponent(id)}/links`, { key: user.key, body: { expiresInMinutes } });
  const linkPath = (res) => (res.json && typeof res.json.url === 'string' ? res.json.url : `/d/${res.json?.token}`);
  const helpers = {
    port, root, storageDir, alice, bob, store, req, upload, list, share, linkPath,
    advance: (ms) => { now += ms; },
    setStoreDelay: (ms) => { delay.ms = ms; },
  };
  try {
    await run(helpers);
  } finally {
    delay.ms = 0;
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(root, { recursive: true, force: true });
  }
}

// Every regular file under dir (recursively), as absolute paths.
function walk(dir) {
  const out = [];
  let entries = [];
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full));
    else if (entry.isFile()) out.push(full);
  }
  return out;
}

// Parses a Content-Disposition value (RFC 6266). Returns { type, params: [[name, value]], filename } or null when the
// value is malformed. filename follows RFC 6266 precedence: filename* (RFC 8187, decoded) over filename. A filename
// without filename* is also tried as raw UTF-8, which browsers accept.
function parseDisposition(header) {
  if (typeof header !== 'string') return null;
  let i = 0;
  const s = header;
  const ws = () => { while (i < s.length && (s[i] === ' ' || s[i] === '\t')) i += 1; };
  const tokenRe = /[!#$%&'*+.^_`|~0-9A-Za-z-]/;
  const readToken = () => { const start = i; while (i < s.length && tokenRe.test(s[i])) i += 1; return s.slice(start, i); };
  ws();
  const type = readToken().toLowerCase();
  if (!type) return null;
  const params = [];
  ws();
  while (i < s.length) {
    if (s[i] !== ';') return null;
    i += 1;
    ws();
    if (i >= s.length) break; // a trailing ";" is tolerated
    const name = readToken().toLowerCase();
    if (!name) return null;
    ws();
    if (s[i] !== '=') return null;
    i += 1;
    ws();
    let value = '';
    if (s[i] === '"') {
      i += 1;
      let closed = false;
      while (i < s.length) {
        if (s[i] === '\\' && i + 1 < s.length) { value += s[i + 1]; i += 2; continue; }
        if (s[i] === '"') { closed = true; i += 1; break; }
        value += s[i];
        i += 1;
      }
      if (!closed) return null;
    } else {
      const start = i;
      while (i < s.length && s[i] !== ';' && s[i] !== ' ' && s[i] !== '\t') i += 1;
      value = s.slice(start, i);
      if (!value) return null;
    }
    params.push([name, value]);
    ws();
  }
  const ext = params.find(([n]) => n === 'filename*');
  const plain = params.find(([n]) => n === 'filename');
  let filename = null;
  if (ext) {
    const m = /^([^']*)'[^']*'(.*)$/.exec(ext[1]);
    if (!m) return null;
    try {
      filename = m[1].toLowerCase() === 'utf-8' ? decodeURIComponent(m[2]) : Buffer.from(unescape(m[2]), 'latin1').toString('latin1');
    } catch { return null; }
  } else if (plain) {
    filename = plain[1];
  }
  const rawUtf8 = !ext && plain ? Buffer.from(plain[1], 'latin1').toString('utf8') : null;
  return { type, params, filename, rawUtf8 };
}

module.exports = { withApp, request, walk, parseDisposition, NOW, MINUTE, MiB };
