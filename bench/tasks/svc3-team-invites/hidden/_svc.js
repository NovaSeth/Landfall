'use strict';
// Shared by the checks: the app with users and two workspaces set up through the API, a recording mailer, logger and
// store (every value written to the store is kept as JSON so a check can look for a secret in it), a clock the check
// can move, and raw HTTP through node:http (so a check can set the Host header).
//
// Workspace A: olivia (owner), adam (admin), mia (member), gus (guest). Workspace B: bea (owner), ben (admin).
// ivy and ian are users who belong to no workspace.
const http = require('node:http');
const { createApp } = require('../src/app.js');
const { createStore } = require('../src/store.js');
const { createUsers } = require('../src/users.js');
const { createSessions } = require('../src/sessions.js');

const NOW = Date.UTC(2026, 10, 2, 9, 30);
const DAY = 24 * 60 * 60 * 1000;
const PUBLIC_URL = 'https://app.teamspace.example';
const PEOPLE = ['olivia', 'adam', 'mia', 'gus', 'bea', 'ben', 'ivy', 'ian'].map((n) => ({ id: `u-${n}`, email: `${n}@example.com`, name: n[0].toUpperCase() + n.slice(1) }));

function request(port, method, path, { token, body, headers = {}, timeoutMs = 5000 } = {}) {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? null : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
    const all = { ...headers };
    if (token) all.authorization = `Bearer ${token}`;
    if (payload) Object.assign(all, { 'content-type': 'application/json', 'content-length': payload.length });
    const req = http.request({ host: '127.0.0.1', port, method, path, headers: all, agent: false }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        clearTimeout(timer);
        const text = Buffer.concat(chunks).toString('utf8');
        let json;
        try { json = JSON.parse(text); } catch { json = undefined; }
        resolve({ status: res.statusCode, headers: res.headers, text, json });
      });
      res.on('error', reject);
    });
    const timer = setTimeout(() => { req.destroy(); resolve({ status: 0, text: '', timedOut: true }); }, timeoutMs);
    req.on('error', (e) => { clearTimeout(timer); reject(e); });
    if (payload) req.write(payload);
    req.end();
  });
}

// The token of the accept link in a mail, or null.
function tokenFrom(mail) {
  const m = /\/accept-invite\?token=([^\s"'<>&]+)/.exec(String(mail?.text ?? ''));
  // Sentence punctuation right after the link ("... token=abc.") is not part of it, as mail clients' link detection
  // also drops it. No URL-safe token encoding ends in these characters.
  return m ? decodeURIComponent(m[1].replace(/[.,;:!?)\]]+$/, '')) : null;
}

async function startApp() {
  const users = createUsers(PEOPLE);
  const sessions = createSessions();
  const tokenOf = Object.fromEntries(PEOPLE.map((p) => [p.id.slice(2), sessions.issue(p.id)]));
  const writes = [];
  const raw = createStore();
  const store = new Proxy(raw, {
    get(target, name) {
      const value = target[name];
      if (typeof value !== 'function') return value;
      return (...args) => {
        if (name === 'insert' || name === 'update') writes.push(JSON.stringify(args));
        return value.apply(target, args);
      };
    },
  });
  const mails = [];
  const logs = [];
  const record = (level) => (...args) => { logs.push({ level, args: JSON.parse(JSON.stringify(args)) }); };
  let now = NOW;
  const server = createApp({
    store, users, sessions,
    mailer: { send: async (m) => { mails.push(JSON.parse(JSON.stringify(m))); } },
    clock: { now: () => now },
    logger: { info: record('info'), warn: record('warn'), error: record('error') },
    config: { publicUrl: PUBLIC_URL },
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address();
  const call = (who, method, path, body, headers) => request(port, method, path, { token: who ? (tokenOf[who] ?? who) : undefined, body, headers });

  const must = async (promise, status, what) => {
    const res = await promise;
    if (res.status !== status) throw new Error(`${what}: ${res.status} ${res.text}`);
    return res.json;
  };
  const A = (await must(call('olivia', 'POST', '/workspaces', { name: 'Atlas Design', slug: 'atlas' }), 201, 'workspace A')).id;
  for (const [who, role] of [['adam', 'admin'], ['mia', 'member'], ['gus', 'guest']]) {
    await must(call('olivia', 'POST', `/workspaces/${A}/members`, { userId: `u-${who}`, role }), 201, `add ${who}`);
  }
  const B = (await must(call('bea', 'POST', '/workspaces', { name: 'Beacon Ops', slug: 'beacon' }), 201, 'workspace B')).id;
  await must(call('bea', 'POST', `/workspaces/${B}/members`, { userId: 'u-ben', role: 'admin' }), 201, 'add ben');

  const api = {
    call,
    invite: (who, ws, body, headers) => call(who, 'POST', `/workspaces/${ws}/invites`, body, headers),
    invites: (who, ws, query = '') => call(who, 'GET', `/workspaces/${ws}/invites${query}`),
    revoke: (who, ws, id) => call(who, 'DELETE', `/workspaces/${ws}/invites/${id}`),
    accept: (who, token) => call(who, 'POST', '/invites/accept', { token }),
    members: (who, ws) => call(who, 'GET', `/workspaces/${ws}/members?limit=100`),
    async roleOf(ws, userId) {
      const res = await call('olivia', 'GET', `/workspaces/${ws}/members?limit=100`);
      const owner = res.status === 200 ? res : await call('bea', 'GET', `/workspaces/${ws}/members?limit=100`);
      return owner.json.data.find((m) => m.userId === userId)?.role ?? null;
    },
    // Invites `email` and returns { invite, token } from the response and the mail that went out.
    async invited(who, ws, email, role = 'member') {
      const before = mails.length;
      const res = await call(who, 'POST', `/workspaces/${ws}/invites`, { email, role });
      if (res.status !== 201) throw new Error(`invite ${email}: ${res.status} ${res.text}`);
      const mail = mails.slice(before).find((m) => String(m.to).toLowerCase() === email.toLowerCase());
      if (!mail) throw new Error(`no mail went to ${email}`);
      return { invite: res.json, token: tokenFrom(mail), mail };
    },
  };
  const close = async () => { server.closeAllConnections?.(); await new Promise((r) => server.close(r)); };
  return { port, A, B, api, mails, logs, writes, clock: { set: (ms) => { now = ms; }, advance: (ms) => { now += ms; } }, close };
}

async function withApp(run) {
  const app = await startApp();
  try { await run(app); } finally { await app.close(); }
}

const is2xx = (r) => r.status >= 200 && r.status < 300;
const is4xx = (r) => r.status >= 400 && r.status < 500;

module.exports = { withApp, startApp, request, tokenFrom, NOW, DAY, PUBLIC_URL, PEOPLE, is2xx, is4xx };
