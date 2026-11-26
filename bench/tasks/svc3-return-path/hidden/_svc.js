'use strict';
// Shared by the checks: the wiki on loopback with two accounts and a few pages, raw HTTP requests (node:http) so that
// any form value reaches the service as sent, and helpers that read a response the way a browser would: a Location
// is resolved against the address of the request with the WHATWG URL parser, and HTML attribute values are decoded.
const http = require('node:http');
const { createServer } = require('../src/server.js');
const { createStore } = require('../src/store.js');
const { createUsers } = require('../src/users.js');

const BASE = 'https://wiki.example.com';
const NOW = Date.UTC(2026, 10, 2, 9, 30);
const PAGES = [
  { name: 'Onboarding', text: 'Read this first. #hr' },
  { name: 'Onboarding checklist', text: 'Laptop, badge, VPN. #hr #it' },
  { name: 'VPN setup', text: 'Install the client. #it' },
  { name: 'Zürich office', text: 'Badge at the front desk. #office' },
  { name: 'Łódź notes', text: 'Kickoff notes. #office' },
];

function request(port, method, path, { form, cookie, headers = {}, timeoutMs = 10000 } = {}) {
  return new Promise((resolve, reject) => {
    const payload = form === undefined ? null : Buffer.from(typeof form === 'string' ? form : new URLSearchParams(form).toString());
    const all = { ...headers };
    if (cookie) all.cookie = cookie;
    if (payload) Object.assign(all, { 'content-type': 'application/x-www-form-urlencoded', 'content-length': payload.length });
    const req = http.request({ host: '127.0.0.1', port, method, path, headers: all, agent: false }, (res) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => {
        clearTimeout(timer);
        resolve({ status: res.statusCode, headers: res.headers, rawHeaders: res.rawHeaders, text: Buffer.concat(chunks).toString('utf8') });
      });
      res.on('error', reject);
    });
    const timer = setTimeout(() => req.destroy(new Error(`${method} ${path}: no answer within ${timeoutMs} ms`)), timeoutMs);
    req.on('error', (error) => { clearTimeout(timer); reject(error); });
    if (payload) req.write(payload);
    req.end();
  });
}

async function startService() {
  const users = createUsers();
  users.add('ada', 'correct horse battery');
  users.add('bob', 'staple paper clip');
  const store = createStore();
  let t = NOW - 100000;
  for (const page of PAGES) await store.putPage({ ...page, updatedAt: (t += 1000), updatedBy: 'ada' });
  const server = createServer({ store, users, clock: { now: () => NOW }, config: { baseUrl: BASE } });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const req = (method, path, opts) => request(port, method, path, opts);
  const api = {
    get: (path, opts) => req('GET', path, opts),
    post: (path, form, opts = {}) => req('POST', path, { ...opts, form }),
    login: (next, { username = 'ada', password = 'correct horse battery', cookie } = {}) => req('POST', '/login', { cookie, form: next === undefined ? { username, password } : { username, password, next } }),
    logout: (next, cookie) => req('POST', '/logout', { cookie, form: next === undefined ? {} : { next } }),
    language: (lang, next, cookie) => req('POST', '/language', { cookie, form: next === undefined ? { lang } : { lang, next } }),
  };
  // A signed-in session cookie for ada.
  async function session() {
    const res = await api.login('/');
    const cookie = (res.headers['set-cookie'] ?? []).map((c) => c.split(';')[0]).find((c) => c.startsWith('sid='));
    if (res.status !== 303 || !cookie) throw new Error(`signing in failed: ${res.status}`);
    return cookie;
  }
  const close = async () => {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  };
  return { port, api, req, session, close };
}

async function withService(run) {
  const service = await startService();
  try {
    await run(service);
  } finally {
    await service.close();
  }
}

// Where a browser goes for a redirect answer to a request for `from` (a path on the wiki).
function landing(res, from = '/login') {
  const location = res.headers.location;
  if (location === undefined) return null;
  return new URL(location, `${BASE}${from}`);
}
const onSite = (url) => url !== null && url.origin === BASE;
// Whether a landing URL is the wiki address `expected` (path and query), however the service chose to percent-encode
// it: the decoded path and the decoded query parameters must be the same.
function sameAddress(url, expected) {
  if (!onSite(url)) return false;
  const want = new URL(expected, BASE);
  const decode = (p) => { try { return decodeURIComponent(p); } catch { return p; } };
  const params = (u) => JSON.stringify([...u.searchParams].sort());
  return decode(url.pathname) === decode(want.pathname) && params(url) === params(want);
}
// Every Set-Cookie value of a response, as an array.
const cookiesOf = (res) => [].concat(res.headers['set-cookie'] ?? []);
const where = (url) => (url ? `${url.pathname}${url.search}` : null);

// HTML character references decoded (numeric ones and the five named ones an escaping function produces).
const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
function htmlDecode(text) {
  return String(text).replace(/&(?:#x([0-9a-f]+)|#(\d+)|(amp|lt|gt|quot|apos));/gi, (_, hex, dec, name) => {
    if (name) return NAMED[name.toLowerCase()];
    const code = hex ? parseInt(hex, 16) : Number(dec);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
  });
}
function attr(tag, name) {
  const m = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(tag);
  return m ? htmlDecode(m[1] ?? m[2] ?? m[3]) : null;
}
// Whether a form's action attribute posts to `path` (written relative or absolute, or left out on a page at `path`).
function postsTo(action, path, pageAt) {
  if (action === null || action === '') return pageAt !== undefined && new URL(pageAt, BASE).pathname === path;
  try {
    const url = new URL(action, `${BASE}${pageAt ?? '/'}`);
    return url.origin === BASE && url.pathname === path;
  } catch {
    return false;
  }
}
// The decoded value of the form field `name` inside a form that posts to `path` (null when there is none). `pageAt` is
// the address of the page, for forms without an action.
function fieldValue(html, path, name, pageAt) {
  for (const form of String(html).matchAll(/<form\b[^>]*>[\s\S]*?<\/form>/gi)) {
    const open = /^<form\b[^>]*>/i.exec(form[0])[0];
    if (!postsTo(attr(open, 'action'), path, pageAt)) continue;
    for (const input of form[0].matchAll(/<input\b[^>]*>/gi)) if (attr(input[0], 'name') === name) return attr(input[0], 'value') ?? '';
  }
  return null;
}

module.exports = { withService, startService, request, landing, onSite, where, sameAddress, cookiesOf, fieldValue, htmlDecode, BASE, PAGES };
