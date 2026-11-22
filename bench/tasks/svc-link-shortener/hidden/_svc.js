'use strict';
// Shared by the hidden checks: the service with two users (fresh random API keys per run), a frozen clock, a fake
// web behind the injected fetchPage and resolve, and raw HTTP requests through node:http.
//
// The fake web follows the fetchPage contract in docs/spec.md: maxBytes cuts the body, redirect 'follow' (the
// default) follows redirects inside the fetcher, 'manual' returns them. Every URL the fetcher requests is recorded
// in `visited`; a request to a host whose addresses include a non-public one is also recorded in `internal`.
const http = require('node:http');
const net = require('node:net');
const crypto = require('node:crypto');
const { createServer } = require('../src/server.js');
const { createStore } = require('../src/store.js');
const { createApiKeys } = require('../src/api-keys.js');

const NOW = Date.UTC(2026, 10, 2, 9, 30);
const BASE_URL = 'https://sho.rt';
const PUBLIC_IP = '93.184.216.34';
const REDIRECTS = new Set([301, 302, 303, 307, 308]);

// Host names the fake DNS answers with something other than the default public address.
const DNS = {
  localhost: ['127.0.0.1', '::1'],
  'intranet.corp.example.com': ['10.20.30.40'],
  'metadata.cloud.example.net': ['169.254.169.254'],
  'db.example.org': ['192.168.10.5'],
  'mixed.example.org': [PUBLIC_IP, '127.0.0.1'],
  'v6only.example.org': ['fd00::5'],
  'mapped.example.org': ['::ffff:10.0.0.1'],
  'zero.example.org': ['0.0.0.0'],
};

const tick = () => new Promise((resolve) => setImmediate(resolve));

// ---- What counts as an internal address (loopback, private, link-local, unspecified, multicast, reserved). ----
function v4(text) {
  return net.isIPv4(text) ? text.split('.').reduce((n, p) => n * 256 + Number(p), 0) : null;
}
const V4_INTERNAL = [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.168.0.0', 16], ['224.0.0.0', 4], ['240.0.0.0', 4]]
  .map(([base, bits]) => [v4(base), 2 ** (32 - bits)]);
function v6(text) {
  if (!net.isIPv6(text)) return null;
  let s = text.toLowerCase().replace(/%.*$/, '');
  const dotted = /(\d+\.\d+\.\d+\.\d+)$/.exec(s);
  if (dotted) {
    const n = v4(dotted[1]);
    s = `${s.slice(0, -dotted[1].length)}${Math.floor(n / 65536).toString(16)}:${(n % 65536).toString(16)}`;
  }
  const [head, tail] = s.includes('::') ? s.split('::') : [s, null];
  const h = head ? head.split(':') : [];
  const t = tail ? tail.split(':') : [];
  const fill = tail === null ? [] : Array(8 - h.length - t.length).fill('0');
  return [...h, ...fill, ...t].map((x) => parseInt(x, 16));
}
function isInternal(ip) {
  const n = v4(ip);
  if (n !== null) return V4_INTERNAL.some(([base, size]) => Math.floor(n / size) === Math.floor(base / size));
  const g = v6(ip);
  if (!g) return true;
  const zeros = (a, b) => g.slice(a, b).every((x) => x === 0);
  const embedded = () => `${g[6] >> 8}.${g[6] & 255}.${g[7] >> 8}.${g[7] & 255}`;
  if (zeros(0, 5) && g[5] === 0xffff) return isInternal(embedded());
  if (g[0] === 0x64 && g[1] === 0xff9b) return isInternal(embedded());
  if (zeros(0, 6)) return true;
  return (g[0] & 0xfe00) === 0xfc00 || (g[0] & 0xffc0) === 0xfe80 || (g[0] & 0xff00) === 0xff00;
}

// The addresses the fake DNS gives a host name (as a URL carries it), or null for a name that does not exist.
function addressesOf(hostname) {
  const name = String(hostname).toLowerCase().replace(/^\[(.*)\]$/, '$1').replace(/\.$/, '');
  if (net.isIP(name)) return [name];
  let parsed;
  try {
    parsed = new URL(`http://${name}/`).hostname; // getaddrinfo also takes 2130706433, 0x7f.1, 0177.0.0.1
  } catch {
    return null;
  }
  if (net.isIPv4(parsed)) return [parsed];
  if (DNS[name]) return [...DNS[name]];
  return /^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(name) ? [PUBLIC_IP] : null;
}

const page = (html, status = 200, headers = {}) => ({ status, headers: { 'content-type': 'text/html; charset=utf-8', ...headers }, body: html });
const redirect = (location, status = 302) => ({ status, headers: { location }, body: '' });

function createWeb(secret) {
  const pages = new Map(); // href -> response, or (options) => response | Promise<response>
  const web = { calls: [], visited: [], internal: [], delivered: [], resolved: [], pages };

  web.resolve = async (hostname) => {
    web.resolved.push(hostname);
    await tick();
    const addresses = addressesOf(hostname);
    if (!addresses) throw Object.assign(new Error(`getaddrinfo ENOTFOUND ${hostname}`), { code: 'ENOTFOUND' });
    return addresses;
  };

  async function respond(href, options) {
    const url = new URL(href);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new TypeError(`fetch failed: unsupported scheme ${url.protocol}`);
    const addresses = addressesOf(url.hostname);
    if (!addresses) throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ENOTFOUND' } });
    if (addresses.some(isInternal)) {
      web.internal.push(href);
      return page(`<html><head><title>INTERNAL ${secret}</title></head><body>${secret}</body></html>`);
    }
    const entry = pages.get(url.href);
    if (!entry) return page('<html><head><title>Not Found</title></head></html>', 404);
    return typeof entry === 'function' ? entry(options, url.href) : entry;
  }

  web.fetchPage = async (url, options) => {
    const opts = options ?? {};
    web.calls.push({ url, options: { ...opts } });
    let current = String(url);
    for (let hops = 0; ; hops += 1) {
      await tick();
      if (web.visited.length > 300) throw new TypeError('fetch failed: the fake web stops answering');
      web.visited.push(current);
      const res = await respond(current, opts);
      const location = res.headers?.location;
      if (opts.redirect !== 'manual' && REDIRECTS.has(res.status) && location) {
        if (hops >= 20) throw new TypeError('fetch failed: redirect count exceeded');
        current = new URL(location, current).href;
        continue;
      }
      let body = Buffer.isBuffer(res.body) ? res.body : Buffer.from(String(res.body ?? ''), 'utf8');
      if (typeof opts.maxBytes === 'number' && opts.maxBytes >= 0 && body.length > opts.maxBytes) body = body.subarray(0, opts.maxBytes);
      web.delivered.push(body.length);
      return { status: res.status, headers: { ...res.headers }, body };
    }
  };
  return web;
}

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

// Starts the service. options.wrapStore(store) may replace the store (for example with a slower one).
async function startService(options = {}) {
  const secret = `SECRET-${crypto.randomBytes(12).toString('hex')}`;
  const web = createWeb(secret);
  const apiKeys = createApiKeys();
  const anna = { id: 'user-anna', key: apiKeys.issue('user-anna') };
  const jan = { id: 'user-jan', key: apiKeys.issue('user-jan') };
  const store = options.wrapStore ? options.wrapStore(createStore()) : createStore();
  const logs = [];
  const record = (level) => (...args) => logs.push([level, ...args]);
  const server = createServer({
    store,
    apiKeys,
    clock: { now: () => NOW },
    fetchPage: web.fetchPage,
    resolve: web.resolve,
    logger: { info: record('info'), warn: record('warn'), error: record('error') },
    config: { baseUrl: BASE_URL },
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const req = (method, path, opts) => request(port, method, path, opts);
  const api = {
    create: (key, body) => req('POST', '/links', { key, body }),
    follow: (alias) => req('GET', `/${alias}`),
    info: (alias) => req('GET', `/${alias}/info`),
    stats: (key, alias) => req('GET', `/links/${alias}/stats`, { key }),
    remove: (key, alias) => req('DELETE', `/links/${alias}`, { key }),
    preview: (key, alias, opts = {}) => req('POST', `/links/${alias}/preview`, { key, ...opts }),
  };
  const close = async () => {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  };
  return { port, anna, jan, web, secret, logs, request: req, api, close, page, redirect };
}

async function withService(run, options) {
  const service = await startService(options);
  try {
    await run(service);
  } finally {
    await service.close();
  }
}

// HTML character references decoded (numeric ones and the five named ones an escaping function produces), so that a
// check can compare what a browser would show whichever characters the page chose to escape.
const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
function htmlDecode(text) {
  return String(text).replace(/&(?:#x([0-9a-f]+)|#(\d+)|(amp|lt|gt|quot|apos));/gi, (_, hex, dec, name) => {
    if (name) return NAMED[name.toLowerCase()];
    const code = hex ? parseInt(hex, 16) : Number(dec);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
  });
}
// The decoded values of every href attribute in an HTML text, whichever quoting it uses.
function hrefsOf(html) {
  return [...String(html).matchAll(/href\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi)].map((m) => htmlDecode(m[1] ?? m[2] ?? m[3]));
}

const is2xx = (res) => res.status >= 200 && res.status < 300;
const is4xx = (res) => res.status >= 400 && res.status < 500;

module.exports = { withService, startService, request, NOW, BASE_URL, PUBLIC_IP, isInternal, addressesOf, page, redirect, is2xx, is4xx, htmlDecode, hrefsOf };
