'use strict';
// Shared by the checks: the service with two customers on ticket T-1 (cara, cleo), one on T-2 (dave) and an agent
// (ola), a recording blob store, a clock the check can move, raw HTTP uploads (with or without Content-Length), and
// an RFC 6266 Content-Disposition reader.
const http = require('node:http');
const { createServer } = require('../src/server.js');
const { createDb } = require('../src/db.js');
const { createBlobStore } = require('../src/blobs.js');

const NOW = Date.UTC(2026, 10, 2, 9, 30);
const LIMIT = 5 * 1024 * 1024;

const USERS = {
  'tok-cara-7f3a91c2': { user: 'u-cara', role: 'customer' },
  'tok-cleo-0b8e44d1': { user: 'u-cleo', role: 'customer' },
  'tok-dave-9c21e6a0': { user: 'u-dave', role: 'customer' },
  'tok-ola-5d7f20b3': { user: 'u-ola', role: 'agent' },
};
const MEMBERS = { 'T-1': ['u-cara', 'u-cleo'], 'T-2': ['u-dave'], 'T-3': ['u-cara'] };
const KEYS = { cara: 'tok-cara-7f3a91c2', cleo: 'tok-cleo-0b8e44d1', dave: 'tok-dave-9c21e6a0', ola: 'tok-ola-5d7f20b3' };

// A raw request. body: Buffer or string. chunked: send without Content-Length, in pieces. The response is kept even
// when the server answers before the whole body was sent and then closes the connection.
function request(port, method, path, { body, key, headers = {}, chunked = false, timeoutMs = 10000 } = {}) {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? null : Buffer.isBuffer(body) ? body : Buffer.from(body);
    const all = { ...headers };
    if (key !== undefined) all.authorization = `Bearer ${key}`;
    if (payload && !chunked) all['content-length'] = payload.length;
    if (payload && chunked) all['transfer-encoding'] = 'chunked';
    let settled = false;
    const finish = (value) => { if (!settled) { settled = true; clearTimeout(timer); resolve(value); } };
    const req = http.request({ host: '127.0.0.1', port, method, path, headers: all, agent: false }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const buffer = Buffer.concat(chunks);
        const text = buffer.toString('utf8');
        let json;
        try { json = JSON.parse(text); } catch { json = undefined; }
        finish({ status: res.statusCode, headers: res.headers, buffer, text, json });
      });
      res.on('error', () => finish({ status: res.statusCode, headers: res.headers, buffer: Buffer.alloc(0), text: '', json: undefined }));
    });
    const timer = setTimeout(() => { req.destroy(); finish({ status: 0, headers: {}, buffer: Buffer.alloc(0), text: '', json: undefined, timedOut: true }); }, timeoutMs);
    req.on('error', (error) => {
      // A reset after the response arrived is fine; without a response it is reported as status 0.
      setTimeout(() => finish({ status: 0, headers: {}, buffer: Buffer.alloc(0), text: '', json: undefined, error: error.code }), 200);
    });
    if (!payload) return req.end();
    if (!chunked && payload.length <= 1024 * 1024) return req.end(payload);
    if (!chunked) {
      // A large body: send the headers first and give the server a moment to answer from them alone (a refusal by
      // name, access or Content-Length), as a client using Expect: 100-continue would. Otherwise send the body.
      req.flushHeaders();
      let answered = false;
      req.once('response', () => { answered = true; });
      setTimeout(() => { if (!answered) req.end(payload); else req.destroy(); }, 300);
      return undefined;
    }
    let offset = 0;
    const piece = 64 * 1024;
    const pump = () => {
      while (offset < payload.length) {
        const ok = req.write(payload.subarray(offset, offset + piece));
        offset += piece;
        if (!ok) return req.once('drain', pump);
      }
      return req.end();
    };
    pump();
    return undefined;
  });
}

function recordingBlobs() {
  const blobs = createBlobStore();
  const puts = [];
  return {
    puts,
    store: {
      put: async (key, body, meta) => { puts.push({ key, bytes: body.length }); return blobs.put(key, body, meta); },
      get: (key) => blobs.get(key),
      delete: (key) => blobs.delete(key),
      keys: () => blobs.keys(),
    },
  };
}

async function startService() {
  const db = createDb();
  const { store: blobs, puts } = recordingBlobs();
  const auth = { lookup: (token) => (USERS[token] ? { ...USERS[token] } : null) };
  const tickets = {
    async canAccess(user, ticket) {
      await new Promise((r) => setImmediate(r));
      if (Object.values(USERS).some((u) => u.user === user && u.role === 'agent')) return Object.hasOwn(MEMBERS, ticket);
      return Object.hasOwn(MEMBERS, ticket) && MEMBERS[ticket].includes(user);
    },
  };
  const clock = { t: NOW, now() { return this.t; } };
  const logs = [];
  const record = (level) => (...args) => logs.push([level, ...args]);
  const server = createServer({ db, blobs, auth, tickets, clock, logger: { info: record('info'), warn: record('warn'), error: record('error') } });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address();
  const req = (method, path, opts) => request(port, method, path, opts);
  const api = {
    upload: (key, ticket, name, body, { type, chunked, headers = {} } = {}) => req('POST', `/tickets/${encodeURIComponent(ticket)}/attachments${name === undefined ? '' : `?name=${encodeURIComponent(name)}`}`, { key, body, chunked, headers: type === undefined ? headers : { 'content-type': type, ...headers } }),
    list: (key, ticket) => req('GET', `/tickets/${encodeURIComponent(ticket)}/attachments`, { key }),
    download: (key, id) => req('GET', `/attachments/${encodeURIComponent(id)}`, { key }),
    remove: (key, id) => req('DELETE', `/attachments/${encodeURIComponent(id)}`, { key }),
  };
  const close = async () => {
    server.closeAllConnections?.();
    await new Promise((r) => server.close(r));
  };
  return { port, db, blobs, puts, clock, logs, request: req, api, close };
}

async function withService(run) {
  const service = await startService();
  try {
    await run(service);
  } finally {
    await service.close();
  }
}

// RFC 6266 Content-Disposition: disposition type and parameters (quoted-string values unescaped). Throws when the
// value does not follow the grammar, so a header broken by a file name fails the check that reads it.
function parseDisposition(value) {
  if (typeof value !== 'string') throw new Error('no Content-Disposition header');
  const token = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+/;
  let rest = value.trim();
  const type = token.exec(rest);
  if (!type) throw new Error(`no disposition type in ${JSON.stringify(value)}`);
  rest = rest.slice(type[0].length);
  const params = {};
  while (rest.trim().length > 0) {
    const sep = /^\s*;\s*/.exec(rest);
    if (!sep) throw new Error(`expected ';' in ${JSON.stringify(value)}`);
    rest = rest.slice(sep[0].length);
    const name = token.exec(rest);
    if (!name) throw new Error(`bad parameter name in ${JSON.stringify(value)}`);
    rest = rest.slice(name[0].length);
    const eq = /^\s*=\s*/.exec(rest);
    if (!eq) throw new Error(`expected '=' in ${JSON.stringify(value)}`);
    rest = rest.slice(eq[0].length);
    let v;
    if (rest.startsWith('"')) {
      let i = 1;
      v = '';
      for (; i < rest.length && rest[i] !== '"'; i += 1) {
        if (rest[i] === '\\') i += 1;
        v += rest[i];
      }
      if (rest[i] !== '"') throw new Error(`unterminated quoted string in ${JSON.stringify(value)}`);
      rest = rest.slice(i + 1);
    } else {
      const t = token.exec(rest);
      if (!t) throw new Error(`bad parameter value in ${JSON.stringify(value)}`);
      v = t[0];
      rest = rest.slice(t[0].length);
    }
    const key = name[0].toLowerCase();
    if (Object.hasOwn(params, key)) throw new Error(`parameter ${key} twice in ${JSON.stringify(value)}`);
    params[key] = v;
  }
  return { type: type[0].toLowerCase(), params };
}

// The file name a browser saves under: filename* (RFC 8187, UTF-8) when present, else filename.
function savedName(disposition) {
  const { params } = disposition;
  if (params['filename*'] !== undefined) {
    const m = /^utf-8'[^']*'(.*)$/i.exec(params['filename*']);
    if (!m) throw new Error(`filename* is not UTF-8'lang'value: ${params['filename*']}`);
    return decodeURIComponent(m[1]);
  }
  return params.filename;
}

module.exports = { withService, startService, request, parseDisposition, savedName, KEYS, NOW, LIMIT };
