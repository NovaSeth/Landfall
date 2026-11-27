'use strict';
// Shared by the checks: the service with two photographers (fresh random keys per run), a clock the check can move,
// a recording logger, raw HTTP through node:http, and a reader for the links on a gallery page.
const http = require('node:http');
const crypto = require('node:crypto');
const { createServer } = require('../src/server.js');
const { createStore } = require('../src/store.js');
const { createPhotographers } = require('../src/photographers.js');

const BASE_URL = 'https://proofs.example';
const START = Date.UTC(2026, 10, 3, 12, 0);

function request(port, method, path, { body, key, headers = {}, timeoutMs = 5000 } = {}) {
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
        const buffer = Buffer.concat(chunks);
        const text = buffer.toString('utf8');
        let json;
        try { json = JSON.parse(text); } catch { json = undefined; }
        resolve({ status: res.statusCode, headers: res.headers, buffer, text, json });
      });
      res.on('error', reject);
    });
    timer = setTimeout(() => {
      req.destroy();
      resolve({ status: 0, headers: {}, buffer: Buffer.alloc(0), text: '', json: undefined, timedOut: true });
    }, timeoutMs);
    req.on('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    if (payload) req.write(payload);
    req.end();
  });
}

const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
function htmlDecode(text) {
  return String(text).replace(/&(?:#x([0-9a-f]+)|#(\d+)|(amp|lt|gt|quot|apos));/gi, (_, hex, dec, name) => {
    if (name) return NAMED[name.toLowerCase()];
    const code = hex ? parseInt(hex, 16) : Number(dec);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
  });
}
// Every src, href and action attribute value of an HTML text, decoded.
function urlsOf(html) {
  return [...String(html).matchAll(/\s(?:src|href|action)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi)].map((m) => htmlDecode(m[1] ?? m[2] ?? m[3]));
}
const decode = (segment) => {
  try { return decodeURIComponent(segment); } catch { return null; }
};
// The client links on a gallery page, by kind ('p', 'o', 'f') and photo name: { p: Map(name -> path), ... }.
function linksOf(html) {
  const out = { p: new Map(), o: new Map(), f: new Map() };
  for (const url of urlsOf(html)) {
    const local = url.startsWith(BASE_URL) ? url.slice(BASE_URL.length) : url;
    const m = /^\/([pof])\/([^/?]+)\/([^/?]+)\?/.exec(local);
    if (m) out[m[1]].set(decode(m[3]), local);
  }
  return out;
}

const PIXEL = (label) => Buffer.from(`\x89PNG fake image ${label}`, 'latin1');

async function startService(options = {}) {
  const photographers = createPhotographers();
  const ola = { id: 'ph-ola', key: photographers.issue('ph-ola') };
  const ben = { id: 'ph-ben', key: photographers.issue('ph-ben') };
  const store = options.wrapStore ? options.wrapStore(createStore()) : createStore();
  const clock = { t: START, now() { return this.t; } };
  const logs = [];
  const record = (level) => (...args) => logs.push([level, ...args]);
  const secret = 'secret' in options ? options.secret : `test-${crypto.randomBytes(16).toString('hex')}`;
  const server = createServer({
    store,
    photographers,
    clock,
    logger: { info: record('info'), warn: record('warn'), error: record('error') },
    config: { baseUrl: BASE_URL, linkSecret: secret },
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const req = (method, path, opts) => request(port, method, path, opts);
  // A client following a link the service handed out.
  const open = (url, method = 'GET') => req(method, url.startsWith(BASE_URL) ? url.slice(BASE_URL.length) : url);

  // Creates a gallery owned by `who` with photos [{ name, contentType?, bytes? }] and returns its gallery link.
  async function gallery(slug, title, photos, { who = ola, days = 7 } = {}) {
    const g = await req('POST', '/galleries', { key: who.key, body: { slug, title } });
    if (g.status !== 201) throw new Error(`create gallery answered ${g.status} ${g.text}`);
    for (const photo of photos) {
      const bytes = photo.bytes ?? PIXEL(photo.name);
      const res = await req('POST', `/galleries/${slug}/photos`, { key: who.key, body: { name: photo.name, contentType: photo.contentType ?? 'image/png', data: bytes.toString('base64') } });
      if (res.status !== 201) throw new Error(`upload ${photo.name} answered ${res.status} ${res.text}`);
    }
    const link = await req('POST', `/galleries/${slug}/links`, { key: who.key, body: { days } });
    if (link.status !== 201) throw new Error(`link answered ${link.status} ${link.text}`);
    return link.json.url;
  }
  async function page(url) {
    const res = await open(url);
    if (res.status !== 200) throw new Error(`gallery page answered ${res.status} ${res.text}`);
    return { res, html: res.text, links: linksOf(res.text) };
  }
  const favourites = async (slug, who = ola) => (await req('GET', `/galleries/${slug}/favourites`, { key: who.key })).json?.favourites;
  const close = async () => {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  };
  return { port, ola, ben, clock, logs, secret, req, open, gallery, page, favourites, close };
}

async function withService(run, options) {
  const service = await startService(options);
  try {
    await run(service);
  } finally {
    await service.close();
  }
}

// Lets work a service does after answering finish before a check asserts that something did not happen.
const settle = () => new Promise((resolve) => setTimeout(resolve, 250));
const is4xx = (res) => res.status >= 400 && res.status < 500;
// A service may answer first and update the store afterwards: polls read() until done(value) holds, for at most
// two seconds, and returns the last value read.
async function eventually(read, done, timeoutMs = 2000) {
  const deadline = Date.now() + timeoutMs;
  let value = await read();
  while (!done(value) && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 20));
    value = await read();
  }
  return value;
}
const sameList = (want) => (got) => Array.isArray(got) && JSON.stringify(got) === JSON.stringify(want);
const sameSet = (want) => (got) => Array.isArray(got) && JSON.stringify([...got].sort()) === JSON.stringify([...want].sort());

module.exports = { withService, startService, request, BASE_URL, START, PIXEL, htmlDecode, urlsOf, linksOf, settle, is4xx, eventually, sameList, sameSet };
