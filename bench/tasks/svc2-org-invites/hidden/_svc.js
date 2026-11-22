'use strict';
// Shared by the hidden checks: the service with a movable clock, real accounts (fresh random API keys per run), an
// outbox mailer that records every message (and can be told to fail), a logger that records every call, and raw
// HTTP requests through node:http. Path parameters are encoded with encodeURIComponent, as a correct client does.
const http = require('node:http');
const { createServer } = require('../src/server.js');
const { createStore } = require('../src/store.js');
const { createAccounts } = require('../src/accounts.js');

const NOW = Date.UTC(2026, 10, 3, 9, 30);
const HOUR = 60 * 60 * 1000;
const enc = encodeURIComponent;

function request(port, method, path, { body, key, timeoutMs = 10000 } = {}) {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? null : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
    const headers = {};
    if (key !== undefined) headers.authorization = `Bearer ${key}`;
    if (payload) Object.assign(headers, { 'content-type': 'application/json', 'content-length': payload.length });
    let timer = null;
    const req = http.request({ host: '127.0.0.1', port, method, path, headers, agent: false }, (res) => {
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
  let time = NOW;
  const clock = { now: () => time };
  const accounts = createAccounts();
  const baseStore = createStore();
  const store = options.wrapStore ? options.wrapStore(baseStore) : baseStore;
  const outbox = { messages: [], attempts: [], failures: 0 };
  const mailer = {
    async send(message) {
      outbox.attempts.push(JSON.parse(JSON.stringify(message)));
      await new Promise((resolve) => setImmediate(resolve));
      if (outbox.failures > 0) {
        outbox.failures -= 1;
        throw new Error('SMTP 451 temporary failure, try again later');
      }
      outbox.messages.push(JSON.parse(JSON.stringify(message)));
    },
  };
  const logs = [];
  const record = (level) => (...args) => logs.push([level, ...args]);
  const server = createServer({ store, accounts, mailer, clock, logger: { info: record('info'), warn: record('warn'), error: record('error') } });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const req = (method, path, opts) => request(port, method, path, opts);

  const user = (email) => accounts.register(email);
  const api = {
    createOrg: (u, body) => req('POST', '/orgs', { key: u.key, body }),
    listOrgs: (u) => req('GET', '/orgs', { key: u.key }),
    getOrg: (u, org) => req('GET', `/orgs/${enc(org)}`, { key: u.key }),
    patchOrg: (u, org, body) => req('PATCH', `/orgs/${enc(org)}`, { key: u.key, body }),
    deleteOrg: (u, org) => req('DELETE', `/orgs/${enc(org)}`, { key: u.key }),
    members: (u, org) => req('GET', `/orgs/${enc(org)}/members`, { key: u.key }),
    patchMember: (u, org, userId, body) => req('PATCH', `/orgs/${enc(org)}/members/${enc(userId)}`, { key: u.key, body }),
    removeMember: (u, org, userId) => req('DELETE', `/orgs/${enc(org)}/members/${enc(userId)}`, { key: u.key }),
    invite: (u, org, body) => req('POST', `/orgs/${enc(org)}/invites`, { key: u.key, body }),
    invites: (u, org) => req('GET', `/orgs/${enc(org)}/invites`, { key: u.key }),
    revoke: (u, org, id) => req('DELETE', `/orgs/${enc(org)}/invites/${enc(id)}`, { key: u.key }),
    accept: (u, token) => req('POST', '/invites/accept', { key: u.key, body: { token } }),
  };

  // Higher-level steps that every check needs; each fails loudly when the service does not do its part.
  const must = (res, status, what) => {
    if (res.status !== status) throw new Error(`${what}: expected ${status}, got ${res.status} ${res.text.slice(0, 200)}`);
    return res;
  };
  async function newOrg(owner, name = 'Acme') {
    return must(await api.createOrg(owner, { name }), 201, 'create org').json.id;
  }
  // Invites an address and returns { id, token } (the token as the mailer received it).
  async function invite(actor, org, email, role = 'member') {
    const before = outbox.messages.length;
    const res = must(await api.invite(actor, org, { email, role }), 201, `invite ${email} as ${role}`);
    const mail = outbox.messages.slice(before).find((m) => m.to === email);
    if (!mail || typeof mail.token !== 'string' || !mail.token) throw new Error(`no invitation mail with a token went to ${email}`);
    return { id: res.json.id, token: mail.token, response: res };
  }
  // Brings a new account into the organization with a role through an invitation; returns the account.
  async function join(actor, org, email, role = 'member') {
    const u = user(email);
    const { token } = await invite(actor, org, email, role);
    must(await api.accept(u, token), 200, `accept by ${email}`);
    return u;
  }
  async function roles(actor, org) {
    const res = must(await api.members(actor, org), 200, 'list members');
    return Object.fromEntries(res.json.map((m) => [m.userId, m.role]));
  }

  const close = async () => {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  };
  return {
    port, request: req, api, user, newOrg, invite, join, roles, must, outbox, logs, store: baseStore, close,
    advance: (ms) => { time += ms; },
    now: () => time,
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

const is2xx = (res) => res.status >= 200 && res.status < 300;
const is4xx = (res) => res.status >= 400 && res.status < 500;
const sameTime = (a, b) => typeof a === 'string' && Date.parse(a) === b;

module.exports = { withService, startService, request, NOW, HOUR, is2xx, is4xx, sameTime };
