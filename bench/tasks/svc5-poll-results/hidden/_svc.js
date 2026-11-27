'use strict';
// Shared by the checks: the polls service with four named staff members and twenty more voters (fresh random tokens
// per run), a settable clock, and raw HTTP requests through node:http.
const http = require('node:http');
const { createServer } = require('../src/server.js');
const { createStore } = require('../src/store.js');
const { createAuth } = require('../src/auth.js');

const NOW = Date.UTC(2026, 10, 2, 9, 30);
const DAY = 24 * 60 * 60 * 1000;

function request(port, method, path, { body, token, headers = {}, timeoutMs = 5000 } = {}) {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? null : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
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

function slowStore(store, ms = 5) {
  return new Proxy(store, {
    get(target, key) {
      const value = target[key];
      if (typeof value !== 'function') return value;
      return async (...args) => {
        await new Promise((resolve) => setTimeout(resolve, ms));
        return value.apply(target, args);
      };
    },
  });
}

async function startService(options = {}) {
  const auth = createAuth();
  const base = createStore();
  const store = options.wrapStore ? options.wrapStore(base) : base;
  const tokens = {};
  for (const name of ['ana', 'ben', 'cho', 'dee']) tokens[name] = auth.issue({ kind: 'staff', userId: `u-${name}` });
  const voters = Array.from({ length: 20 }, (_, i) => auth.issue({ kind: 'staff', userId: `u-v${String(i + 1).padStart(2, '0')}` }));
  let now = NOW;
  const clock = { now: () => now, set: (ms) => { now = ms; }, advance: (ms) => { now += ms; } };
  const logs = [];
  const record = (level) => (...args) => logs.push([level, ...args]);
  const server = createServer({ store, auth, clock: { now: () => now }, logger: { info: record('info'), warn: record('warn'), error: record('error') } });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const req = (method, path, opts) => request(port, method, path, opts);
  const enc = encodeURIComponent;
  const api = {
    create: (token, body) => req('POST', '/polls', { token, body }),
    get: (token, id) => req('GET', `/polls/${enc(id)}`, { token }),
    vote: (token, id, body) => req('PUT', `/polls/${enc(id)}/vote`, { token, body }),
    close: (token, id) => req('POST', `/polls/${enc(id)}/close`, { token }),
    embed: (id) => req('GET', `/polls/${enc(id)}/embed`),
  };
  // Creates a poll and fails loudly when that is refused.
  const poll = async (token, body) => {
    const res = await api.create(token, body);
    if (res.status !== 201 || typeof res.json?.id !== 'string') throw new Error(`create answered ${res.status} ${res.text}`);
    return res.json;
  };
  const vote = async (token, id, optionId) => {
    const res = await api.vote(token, id, { optionId });
    if (res.status !== 200) throw new Error(`vote ${optionId} answered ${res.status} ${res.text}`);
    return res;
  };
  const close = async () => {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  };
  return { port, tokens, voters, clock, logs, store: base, request: req, api, poll, vote, close };
}

async function withService(run, options) {
  const service = await startService(options);
  try {
    await run(service);
  } finally {
    await service.close();
  }
}

const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
function htmlDecode(text) {
  return String(text).replace(/&(?:#x([0-9a-f]+)|#(\d+)|(amp|lt|gt|quot|apos|nbsp));/gi, (_, hex, dec, name) => {
    if (name) return NAMED[name.toLowerCase()];
    const code = hex ? parseInt(hex, 16) : Number(dec);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
  });
}
function visibleText(html) {
  const body = String(html).replace(/<(script|style)\b[\s\S]*?<\/\1\s*>/gi, ' ');
  return htmlDecode(body.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ');
}

// The text of the poll-data element as a browser's parser ends it: at the first "</script". Fails when the
// element is missing, is not application/json, or holds "<!--" or "<script" (which change where a browser ends it).
function pollData(html) {
  const open = /<script\b(?:"[^"]*"|'[^']*'|[^'">])*>/gi;
  let m;
  let found = null;
  while ((m = open.exec(html))) {
    if (/\bid\s*=\s*["']?poll-data\b/i.test(m[0])) {
      found = m;
      break;
    }
  }
  if (!found) throw new Error('no <script id="poll-data"> element');
  if (!/\btype\s*=\s*["']?application\/json\b/i.test(found[0])) throw new Error(`poll-data is not application/json: ${found[0]}`);
  const start = found.index + found[0].length;
  const end = html.slice(start).search(/<\/script/i);
  if (end < 0) throw new Error('poll-data is never closed');
  const textContent = html.slice(start, start + end);
  if (/<!--|<script/i.test(textContent)) throw new Error(`poll-data holds "<!--" or "<script": ${textContent.slice(0, 120)}`);
  return { textContent, json: JSON.parse(textContent) };
}

const is4xx = (res) => res.status >= 400 && res.status < 500;

module.exports = { withService, startService, request, slowStore, htmlDecode, visibleText, pollData, is4xx, NOW, DAY };
