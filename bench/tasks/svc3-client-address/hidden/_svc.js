'use strict';
// Shared by the checks: the service on loopback with a fake mailer and audit log, a clock the check can move, and
// raw HTTP requests (node:http) so that any request header can be sent.
//
// Every connection comes from 127.0.0.1. The three deployments differ only in config.trustedProxies:
//   PROXY  - 127.0.0.1 is our one load balancer; X-Forwarded-For carries what the balancer appended.
//   CHAIN  - 10.0.0.2 is the edge balancer, 127.0.0.1 the internal one; X-Forwarded-For is "<client>, 10.0.0.2".
//   DIRECT - the balancers are elsewhere (10.0.0.1, 10.0.0.2), so 127.0.0.1 is a client connecting directly.
const http = require('node:http');
const net = require('node:net');
const { createServer } = require('../src/server.js');
const { createStore } = require('../src/store.js');

const START = Date.UTC(2026, 10, 2, 8, 0);
const MINUTE = 60 * 1000;
const PROXY = ['127.0.0.1'];
const CHAIN = ['10.0.0.2', '127.0.0.1'];
const DIRECT = ['10.0.0.1', '10.0.0.2'];
const PASSWORD = 'correct horse battery';

function request(port, method, path, { body, token, headers = {}, timeoutMs = 10000 } = {}) {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? null : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
    const all = { ...headers };
    if (token !== undefined) all.authorization = `Bearer ${token}`;
    if (payload) Object.assign(all, { 'content-type': 'application/json', 'content-length': payload.length });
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
    const timer = setTimeout(() => req.destroy(new Error(`${method} ${path}: no answer within ${timeoutMs} ms`)), timeoutMs);
    req.on('error', (error) => { clearTimeout(timer); reject(error); });
    if (payload) req.write(payload);
    req.end();
  });
}

// config: the whole config object the service gets (trustedProxies may be left out on purpose).
async function startService(config = { trustedProxies: PROXY }) {
  let now = START;
  const clock = { now: () => now };
  const mails = [];
  const entries = [];
  const server = createServer({
    store: createStore(),
    clock,
    mailer: { send: async (mail) => { mails.push(mail); } },
    audit: { record: (entry) => { entries.push(structuredClone(entry)); } },
    config: { resetUrl: 'https://portal.example.com/reset', ...config },
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const req = (method, path, opts) => request(port, method, path, opts);
  let seeded = 0;
  const api = {
    signup: (email, headers = {}, password = PASSWORD) => req('POST', '/signup', { body: { email, password }, headers }),
    login: (email, password, headers = {}) => req('POST', '/login', { body: { email, password }, headers }),
    sessions: (token, headers = {}) => req('GET', '/sessions', { token, headers }),
    logout: (token, headers = {}) => req('POST', '/logout', { token, headers }),
    reset: (email, headers = {}) => req('POST', '/password-reset', { body: { email }, headers }),
    confirm: (token, password, headers = {}) => req('POST', '/password-reset/confirm', { body: { token, password }, headers }),
  };
  // Creates an account. Behind the balancer each account comes from its own address (192.0.2.x), so that seeding
  // never touches a throttle the check looks at; a direct deployment moves the clock past the sign-up window first.
  async function seed(email, password = PASSWORD) {
    seeded += 1;
    let headers = {};
    if (!config.trustedProxies?.includes('127.0.0.1')) now += 61 * MINUTE;
    else headers = { 'x-forwarded-for': config.trustedProxies === CHAIN ? `192.0.2.${seeded}, 10.0.0.2` : `192.0.2.${seeded}` };
    const res = await api.signup(email, headers, password);
    if (res.status !== 201) throw new Error(`seeding ${email} answered ${res.status} ${res.text}`);
    return res.json;
  }
  const close = async () => {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  };
  return { port, api, req, seed, mails, entries, clock: { advance: (ms) => { now += ms; }, now: () => now }, close };
}

async function withService(config, run) {
  const service = await startService(config);
  try {
    await run(service);
  } finally {
    await service.close();
  }
}

// What the balancer sends for a client: the client's own X-Forwarded-For (if any) with the client address appended.
const via = (client, prefix) => ({ 'x-forwarded-for': prefix ? `${prefix}, ${client}` : client });
const viaChain = (client, prefix) => ({ 'x-forwarded-for': prefix ? `${prefix}, ${client}, 10.0.0.2` : `${client}, 10.0.0.2` });

const tokenFrom = (mail) => /[?&]token=([^&\s]+)/.exec(mail.text)[1];
const isAddress = (value) => typeof value === 'string' && net.isIP(value) !== 0;
const events = (entries, event) => entries.filter((e) => e.event === event);

// Headers that some proxies set and that our balancers neither set nor remove: anything in them is the client's.
const SPOOF_HEADERS = (n) => ({
  'x-real-ip': `100.${n}.1.1`,
  forwarded: `for=100.${n}.2.2;proto=https`,
  'true-client-ip': `100.${n}.3.3`,
  'x-client-ip': `100.${n}.4.4`,
  'cf-connecting-ip': `100.${n}.5.5`,
  'x-cluster-client-ip': `100.${n}.6.6`,
  'fastly-client-ip': `100.${n}.7.7`,
});

module.exports = { withService, startService, request, via, viaChain, tokenFrom, isAddress, events, SPOOF_HEADERS, PROXY, CHAIN, DIRECT, PASSWORD, MINUTE, START };
