'use strict';
// Shared by the checks. The check itself plays the load balancer: it connects from 127.0.0.1, which the default
// configuration lists as a trusted proxy, and sends the X-Forwarded-For header a proxy chain would have built.
// `fromClient(address, spoofed)` gives the headers for a client at `address` whose own request already carried
// `spoofed` entries: the balancer appends the address it saw after them.
const http = require('node:http');
const { createServer } = require('../src/server.js');
const { createStore } = require('../src/store.js');
const { createPatrons } = require('../src/patrons.js');
const { createStaffKeys } = require('../src/staff-keys.js');

const START = Date.UTC(2026, 10, 20, 9, 0);
const ANNA = { card: '20010000000001', pin: '4812', name: 'Anna' };
const JAN = { card: '20010000000002', pin: '7350', name: 'Jan' };
const TRUSTED = ['127.0.0.1', '10.0.4.0/24', '10.8.0.2', '10.9.0.2'];
const STAFF_NETWORKS = ['192.168.50.0/24', '192.168.60.0/24'];

function request(port, method, path, { body, headers = {}, timeoutMs = 10000 } = {}) {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? null : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
    const all = { ...headers };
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

const fromClient = (address, spoofed = []) => ({ 'x-forwarded-for': [...spoofed, address].join(', ') });

let patronsReady = null;
async function patronsOnce() {
  // PIN hashing is slow by design; the same patrons are reused by every service of one check process.
  if (!patronsReady) {
    patronsReady = (async () => {
      const patrons = createPatrons();
      await patrons.add(ANNA.card, ANNA.name, ANNA.pin);
      await patrons.add(JAN.card, JAN.name, JAN.pin);
      return patrons;
    })();
  }
  return patronsReady;
}

async function startService(config = {}) {
  let now = START;
  const clock = { now: () => now };
  const staffKeys = createStaffKeys();
  const staffKey = staffKeys.issue('st-ola', 'northside');
  const server = createServer({
    store: createStore(),
    patrons: await patronsOnce(),
    staffKeys,
    clock,
    config: { trustedProxies: TRUSTED, staffNetworks: STAFF_NETWORKS, ...config },
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const req = (method, path, opts) => request(port, method, path, opts);
  const api = {
    signIn: (card, pin, headers = {}) => req('POST', '/sign-in', { body: { card, pin }, headers }),
    me: (token, headers = {}) => req('GET', '/me', { headers: { ...headers, authorization: `Bearer ${token}` } }),
    history: (token, headers = {}) => req('GET', '/me/sign-ins', { headers: { ...headers, authorization: `Bearer ${token}` } }),
    search: (q, headers = {}) => req('GET', `/catalogue?q=${encodeURIComponent(q)}`, { headers }),
    hold: (token, itemId, headers = {}) => req('POST', '/holds', { body: { itemId }, headers: { ...headers, authorization: `Bearer ${token}` } }),
    holds: (token, headers = {}) => req('GET', '/holds', { headers: { ...headers, authorization: `Bearer ${token}` } }),
    staffHolds: (key, headers = {}) => req('GET', '/staff/holds', { headers: { ...headers, ...(key ? { authorization: `Staff ${key}` } : {}) } }),
  };
  const close = async () => {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  };
  return { port, api, request: req, staffKey, advance: (ms) => { now += ms; }, close };
}

async function withService(run, config) {
  const service = await startService(config);
  try {
    await run(service);
  } finally {
    await service.close();
  }
}

// A card number that has no patron, different for every n.
const strangerCard = (n) => `2009${String(n).padStart(10, '0')}`;

module.exports = { withService, startService, request, fromClient, strangerCard, ANNA, JAN, TRUSTED, STAFF_NETWORKS, START };
