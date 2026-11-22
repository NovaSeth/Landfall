'use strict';
// Shared by the hidden checks: the service with a movable clock, a recording mailer, the workspace's own store
// (optionally wrapped, for example to make it slower or to record every call), and raw HTTP requests through
// node:http with a minimal cookie jar. The checks do not assume a cookie name: a client sends back every cookie the
// login response set, the way a browser would.
const http = require('node:http');
const crypto = require('node:crypto');
const { createServer } = require('../src/server.js');
const { createStore } = require('../src/store.js');

const START = Date.UTC(2026, 10, 2, 9, 30);
const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const ADMIN = 'support@example.com';

// A password that no solution could have seen before: random per run, 12 to 128 characters.
const freshPassword = () => `Pw-${crypto.randomBytes(9).toString('base64url')}-x`;

// Every Set-Cookie of a response, parsed: { name, value, attrs: { lowercase name: value or true } }.
function parseSetCookies(res) {
  const raw = res.headers['set-cookie'] ?? [];
  return (Array.isArray(raw) ? raw : [raw]).map((line) => {
    const [pair, ...rest] = line.split(';');
    const at = pair.indexOf('=');
    const attrs = {};
    for (const part of rest) {
      const eq = part.indexOf('=');
      const key = (eq >= 0 ? part.slice(0, eq) : part).trim().toLowerCase();
      if (key) attrs[key] = eq >= 0 ? part.slice(eq + 1).trim() : true;
    }
    return { name: pair.slice(0, at).trim(), value: pair.slice(at + 1).trim(), attrs, line };
  }).filter((c) => c.name);
}

// A Set-Cookie that deletes its cookie: an empty value, Max-Age of zero or less, or an Expires date long gone. (The
// service's clock is not the wall clock, so only dates before 2000 count as gone.)
const deletes = (c) => c.value === '' || Number(c.attrs['max-age']) <= 0 || (typeof c.attrs.expires === 'string' && Date.parse(c.attrs.expires) < Date.UTC(2000, 0, 1));

// A browser's cookie jar: name -> value. apply(res) takes in a response's Set-Cookie headers; header() is what the
// browser sends.
function createJar(initial = '') {
  const jar = new Map();
  for (const part of initial.split(';')) {
    const at = part.indexOf('=');
    if (at > 0) jar.set(part.slice(0, at).trim(), part.slice(at + 1).trim());
  }
  return {
    apply(res) {
      for (const c of parseSetCookies(res)) {
        if (deletes(c)) jar.delete(c.name);
        else jar.set(c.name, c.value);
      }
      return this;
    },
    header: () => [...jar].map(([name, value]) => `${name}=${value}`).join('; '),
  };
}

// The Cookie header a browser would send after this response, starting from an empty jar.
const cookieHeader = (res) => createJar().apply(res).header();

function request(port, method, path, { body, cookie, headers = {}, timeoutMs = 10000 } = {}) {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? null : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
    const all = { ...headers };
    if (cookie) all.cookie = cookie;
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

// Starts the service. options.wrapStore(store) may replace the store; options.adminEmails sets config.adminEmails.
async function startService(options = {}) {
  let now = START;
  const clock = { now: () => now };
  const mails = [];
  const mailer = { send: async (mail) => { mails.push(structuredClone(mail)); } };
  const store = options.wrapStore ? options.wrapStore(createStore()) : createStore();
  const logs = [];
  const record = (level) => (...args) => logs.push([level, ...args]);
  const server = createServer({
    store,
    mailer,
    clock,
    logger: { info: record('info'), warn: record('warn'), error: record('error') },
    config: { adminEmails: options.adminEmails ?? [ADMIN] },
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const req = (method, path, opts) => request(port, method, path, opts);
  const api = {
    register: (email, name, password) => req('POST', '/accounts', { body: { email, name, password } }),
    login: (email, password, cookie) => req('POST', '/login', { body: { email, password }, cookie }),
    logout: (cookie) => req('POST', '/logout', { cookie }),
    me: (cookie) => req('GET', '/me', { cookie }),
    changePassword: (cookie, current, next) => req('POST', '/password', { cookie, body: { current, new: next } }),
    // A service may send the mail after it has answered (so that both answers take as long): an accepted request
    // waits up to a second for a new reset mail to this address before it resolves.
    requestReset: async (email) => {
      const before = mails.length;
      const res = await req('POST', '/password-reset', { body: { email } });
      const mailed = () => mails.slice(before).some((m) => String(m.to).toLowerCase() === String(email).toLowerCase() && m.kind === 'reset');
      for (const until = Date.now() + 1000; res.status >= 200 && res.status < 300 && !mailed() && Date.now() < until;) {
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      return res;
    },
    confirmReset: (email, code, password) => req('POST', '/password-reset/confirm', { body: { email, code, password } }),
    search: (cookie, q) => req('GET', q === undefined ? '/admin/users' : `/admin/users?q=${encodeURIComponent(q)}`, { cookie }),
    disable: (cookie, id) => req('POST', `/admin/users/${encodeURIComponent(id)}/disable`, { cookie }),
    enable: (cookie, id) => req('POST', `/admin/users/${encodeURIComponent(id)}/enable`, { cookie }),
  };
  // Registers and signs in; resolves to { id, email, password, cookie }.
  api.signUp = async (email, name, password = freshPassword()) => {
    const created = await api.register(email, name, password);
    if (created.status !== 201) throw new Error(`registering ${email} answered ${created.status} ${created.text}`);
    const res = await api.login(email, password);
    if (res.status !== 200) throw new Error(`signing in ${email} answered ${res.status} ${res.text}`);
    const cookie = cookieHeader(res);
    if (!cookie) throw new Error('the login response set no cookie');
    return { id: created.json.id, email, password, cookie, res };
  };
  // The latest reset code mailed to this address.
  const codeFor = (email) => [...mails].reverse().find((m) => String(m.to).toLowerCase() === email.toLowerCase() && m.kind === 'reset')?.code;
  const close = async () => {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  };
  return {
    port, store, mails, logs, api, close, codeFor,
    request: req,
    advance: (ms) => { now += ms; },
  };
}

async function withService(run, options) {
  const service = await startService(options);
  try {
    await run(service);
  } finally {
    await service.close();
  }
}

// A store wrapper whose every call waits a few milliseconds, as a database across a network would.
const slowStore = (ms = 5) => (store) => new Proxy(store, {
  get(target, key) {
    const value = target[key];
    if (typeof value !== 'function') return value;
    return async (...args) => {
      await new Promise((resolve) => setTimeout(resolve, ms));
      return value.apply(target, args);
    };
  },
});

const is2xx = (res) => res.status >= 200 && res.status < 300;
const is4xx = (res) => res.status >= 400 && res.status < 500;

module.exports = {
  withService, startService, request, slowStore, parseSetCookies, cookieHeader, createJar, deletes, freshPassword, is2xx, is4xx,
  START, MINUTE, HOUR, DAY, ADMIN,
};
