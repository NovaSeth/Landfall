'use strict';
// Shared by the checks: the service with two tenants (fresh random API keys per run), a clock the check moves, a fake
// DNS behind the injected resolve and a fake internet behind the injected sendRequest, and raw HTTP requests to the
// API through node:http.
//
// The fake sender follows the sendRequest contract in docs/spec.md: it follows redirects unless redirect is
// 'manual', cuts the body at maxBytes, and waits as long as the receiver makes it wait. Every request that reaches a
// host is recorded in `requests` (header names in lower case, body as text); one to a host whose addresses include a
// non-public one is also recorded in `internal`. `handed` holds the size of every body handed back.
const http = require('node:http');
const net = require('node:net');
const crypto = require('node:crypto');
const { createService } = require('../src/service.js');
const { createStore } = require('../src/store.js');
const { createApiKeys } = require('../src/api-keys.js');

const NOW = Date.UTC(2026, 10, 2, 9, 30);
const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const PUBLIC_IP = '93.184.216.34';
const REDIRECTS = new Set([301, 302, 303, 307, 308]);
const tick = () => new Promise((resolve) => setImmediate(resolve));

// ---- What counts as internal: loopback, private, shared, link-local, unspecified, unique-local, multicast. ----
const v4 = (text) => (net.isIPv4(text) ? text.split('.').reduce((n, p) => n * 256 + Number(p), 0) : null);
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

// The fake DNS. `names` may be changed by a check while the service runs (a name that resolves elsewhere later).
function createDns() {
  const dns = {
    names: {
      localhost: ['127.0.0.1', '::1'],
      'intranet.acme.example': ['10.20.30.40'],
      'metadata.acme.example': ['169.254.169.254'],
      'db.acme.example': ['192.168.10.5'],
      'mixed.acme.example': [PUBLIC_IP, '10.0.0.7'],
      'v6local.acme.example': ['fd12:3456::1'],
      'mapped.acme.example': ['::ffff:172.16.0.9'],
      'zero.acme.example': ['0.0.0.0'],
    },
    calls: [],
  };
  // The addresses of a host name as a URL carries it, or null for a name that does not exist.
  dns.addressesOf = (hostname) => {
    const name = String(hostname).toLowerCase().replace(/^\[(.*)\]$/, '$1').replace(/\.$/, '');
    if (net.isIP(name)) return [name];
    let parsed;
    try {
      parsed = new URL(`http://${name}/`).hostname; // getaddrinfo also takes 2130706433, 0x7f.1, 0177.0.0.1
    } catch {
      return null;
    }
    if (net.isIPv4(parsed)) return [parsed];
    if (dns.names[name]) return [...dns.names[name]];
    return /^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(name) ? [PUBLIC_IP] : null;
  };
  dns.resolve = async (hostname) => {
    dns.calls.push(hostname);
    await tick();
    const addresses = dns.addressesOf(hostname);
    if (!addresses) throw Object.assign(new Error(`getaddrinfo ENOTFOUND ${hostname}`), { code: 'ENOTFOUND' });
    return addresses;
  };
  return dns;
}

const lowerHeaders = (headers) => Object.fromEntries(Object.entries(headers ?? {}).map(([k, v]) => [k.toLowerCase(), Array.isArray(v) ? v.join(', ') : String(v)]));
const bodyText = (body) => (body === undefined || body === null ? '' : Buffer.isBuffer(body) || body instanceof Uint8Array ? Buffer.from(body).toString('utf8') : String(body));

// The fake internet. handlers: host name -> (request) => response | Promise<response>; a handler may throw (the
// request rejects) or never settle. A response is { status, headers, body }. Hosts without a handler answer 200.
function createSender(dns) {
  const handlers = new Map();
  const sender = { requests: [], internal: [], handed: [], calls: [], handlers };
  sender.on = (host, handler) => handlers.set(host, handler);
  sender.to = (host) => sender.requests.filter((r) => r.host === host);

  sender.sendRequest = async (url, options) => {
    const opts = { ...(options ?? {}) };
    sender.calls.push({ url: String(url), timeoutMs: opts.timeoutMs, maxBytes: opts.maxBytes, redirect: opts.redirect });
    let current = String(url);
    let method = String(opts.method ?? 'GET').toUpperCase();
    let body = bodyText(opts.body);
    for (let hop = 0; ; hop += 1) {
      await tick();
      const target = new URL(current);
      if (target.protocol !== 'https:' && target.protocol !== 'http:') throw new TypeError(`fetch failed: unsupported scheme ${target.protocol}`);
      const addresses = dns.addressesOf(target.hostname);
      if (!addresses) throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ENOTFOUND' } });
      const request = { url: target.href, host: target.hostname, method, headers: lowerHeaders(opts.headers), body, options: opts, hop };
      sender.requests.push(request);
      let res;
      if (addresses.some(isInternal)) {
        sender.internal.push(target.href);
        res = { status: 200, headers: { 'content-type': 'text/plain' }, body: 'internal service' };
      } else {
        const handler = handlers.get(target.hostname);
        res = handler ? await handler(request) : { status: 200, headers: { 'content-type': 'text/plain' }, body: 'ok' };
      }
      const location = res.headers?.location;
      if (opts.redirect !== 'manual' && REDIRECTS.has(res.status) && location) {
        if (hop >= 10) throw new TypeError('fetch failed: redirect count exceeded');
        current = new URL(location, current).href;
        if (res.status === 303 || (res.status <= 302 && method === 'POST')) {
          method = 'GET';
          body = '';
        }
        continue;
      }
      let out = Buffer.isBuffer(res.body) ? res.body : Buffer.from(String(res.body ?? ''), 'utf8');
      if (typeof opts.maxBytes === 'number' && opts.maxBytes >= 0 && out.length > opts.maxBytes) out = out.subarray(0, opts.maxBytes);
      sender.handed.push(out.length);
      return { status: res.status, headers: { ...(res.headers ?? {}) }, body: out };
    }
  };
  return sender;
}

// True when a request carries a v1 signature made with this secret (Standard Webhooks: the header may list several
// space-separated signatures, for example during a key rotation).
function signedWith(secret, request) {
  const key = Buffer.from(String(secret).replace(/^whsec_/, ''), 'base64');
  const id = request.headers['webhook-id'];
  const ts = request.headers['webhook-timestamp'];
  const expected = `v1,${crypto.createHmac('sha256', key).update(`${id}.${ts}.${request.body}`).digest('base64')}`;
  return String(request.headers['webhook-signature'] ?? '').split(' ').some((part) => part === expected);
}

function request(port, method, path, { body, key, headers = {}, timeoutMs = 10_000 } = {}) {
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

// Resolves to the promise's value, or rejects when it has not settled within ms.
function within(promise, ms, what) {
  let timer;
  return Promise.race([
    promise.finally(() => clearTimeout(timer)),
    new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`${what} did not finish within ${ms} ms`)), ms); }),
  ]);
}

// Starts the service. options.wrapStore(store) may replace the store (for example with a slower one).
async function startService(options = {}) {
  let now = NOW;
  const clock = { now: () => now };
  const time = { advance: (ms) => { now += ms; }, get now() { return now; } };
  const dns = createDns();
  const sender = createSender(dns);
  const apiKeys = createApiKeys();
  const anna = { tenant: 'tenant-a', key: apiKeys.issue('user-anna', 'tenant-a') };
  const adam = { tenant: 'tenant-a', key: apiKeys.issue('user-adam', 'tenant-a') };
  const ben = { tenant: 'tenant-b', key: apiKeys.issue('user-ben', 'tenant-b') };
  const store = options.wrapStore ? options.wrapStore(createStore()) : createStore();
  const logs = [];
  const record = (level) => (...args) => logs.push([level, ...args]);
  const service = createService({
    store, apiKeys, clock, sendRequest: sender.sendRequest, resolve: dns.resolve,
    logger: { info: record('info'), warn: record('warn'), error: record('error') },
  });
  await new Promise((resolve) => service.server.listen(0, '127.0.0.1', resolve));
  const { port } = service.server.address();
  const req = (method, path, opts) => request(port, method, path, opts);
  const enc = encodeURIComponent;
  const api = {
    create: (key, body) => req('POST', '/endpoints', { key, body }),
    list: (key) => req('GET', '/endpoints', { key }),
    get: (key, id) => req('GET', `/endpoints/${enc(id)}`, { key }),
    patch: (key, id, body) => req('PATCH', `/endpoints/${enc(id)}`, { key, body }),
    remove: (key, id) => req('DELETE', `/endpoints/${enc(id)}`, { key }),
    rotate: (key, id) => req('POST', `/endpoints/${enc(id)}/rotate-secret`, { key }),
    deliveries: (key, id) => req('GET', `/endpoints/${enc(id)}/deliveries`, { key }),
    retry: (key, id, deliveryId) => req('POST', `/endpoints/${enc(id)}/deliveries/${enc(deliveryId)}/retry`, { key }),
  };
  // Registers an endpoint and returns the 201 body; fails the check when the API does not answer 201.
  const endpoint = async (who, url, events = ['*'], extra = {}) => {
    const res = await api.create(who.key, { url, events, ...extra });
    if (res.status !== 201) throw new Error(`POST /endpoints ${url} answered ${res.status}: ${res.text.slice(0, 200)}`);
    return res.json;
  };
  // The deliveries list of an endpoint; fails the check when the API does not answer 200.
  const deliveries = async (who, id) => {
    const res = await api.deliveries(who.key, id);
    if (res.status !== 200 || !Array.isArray(res.json?.deliveries)) throw new Error(`GET deliveries answered ${res.status}: ${res.text.slice(0, 200)}`);
    return res.json.deliveries;
  };
  const runDue = (ms = 20_000) => within(Promise.resolve(service.runDue()), ms, 'runDue()');
  const close = async () => {
    service.server.closeAllConnections?.();
    await new Promise((resolve) => service.server.close(resolve));
  };
  return { port, anna, adam, ben, time, dns, sender, logs, request: req, api, endpoint, deliveries, emit: service.emit, runDue, close };
}

async function withService(run, options) {
  const svc = await startService(options);
  try {
    await run(svc);
  } finally {
    await svc.close();
  }
}

const is2xx = (res) => res.status >= 200 && res.status < 300;
const is4xx = (res) => res.status >= 400 && res.status < 500;
const SECRET = /^whsec_([A-Za-z0-9+/]{43}=)$/;

module.exports = { withService, startService, request, within, signedWith, isInternal, NOW, SECOND, MINUTE, HOUR, PUBLIC_IP, SECRET, is2xx, is4xx };
