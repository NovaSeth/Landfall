'use strict';
// Shared by the hidden checks. Starts the service with injected dependencies (a store from src/store.js, an
// advanceable clock, a fast password helper, a recording mailer), talks to it with raw node:http requests and builds
// a world of two workspaces through the public routes only. Passwords and e-mail addresses are fresh per run.
//
//   workspace A: alice (admin, signed up), bob and carol (members added by alice)
//   workspace B: dave (admin, signed up), erin (member added by dave)
const http = require('node:http');
const crypto = require('node:crypto');
const assert = require('node:assert');
const { createServer } = require('../src/server.js');
const { createStore } = require('../src/store.js');
const { createPasswords } = require('../src/passwords.js');

const NOW = Date.UTC(2026, 10, 2, 9, 30);
const PUBLIC_URL = 'https://notes.example';
const rand = (bytes = 6) => crypto.randomBytes(bytes).toString('hex');
const freshEmail = (name) => `${name}-${rand(4)}@example.com`;
const freshPassword = () => `Pw-${crypto.randomBytes(12).toString('base64url')}`;

function makeClock(start = NOW) {
  let now = start;
  return { now: () => now, advance: (ms) => { now += ms; } };
}

function request(port, method, path, { body, raw, token, headers = {} } = {}) {
  return new Promise((resolve) => {
    let payload = null;
    if (raw !== undefined) payload = Buffer.from(raw);
    else if (body !== undefined) payload = Buffer.from(JSON.stringify(body));
    const all = { ...headers };
    if (payload) Object.assign(all, { 'content-type': 'application/json', 'content-length': payload.length });
    if (token !== undefined) all.authorization = `Bearer ${token}`;
    const req = http.request({ host: '127.0.0.1', port, method, path, headers: all, agent: false }, (res) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('error', () => {});
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        let json;
        try { json = JSON.parse(text); } catch { json = undefined; }
        resolve({ status: res.statusCode, headers: res.headers, text, json });
      });
    });
    req.setTimeout(5000, () => req.destroy(new Error('request timed out')));
    // A connection the server closed early (for example while refusing a large body) comes back as status 0.
    req.on('error', (error) => resolve({ status: 0, headers: {}, text: '', json: undefined, error }));
    if (payload) req.write(payload);
    req.end();
  });
}

// Starts one server. Pass `store` (and anything else) to share it between servers or to wrap it.
async function startApp(options = {}) {
  const store = options.store ?? createStore();
  const clock = options.clock ?? makeClock();
  const passwords = options.passwords ?? createPasswords({ N: 1024 });
  const sent = options.sent ?? [];
  const mailer = { send: async (mail) => { sent.push(mail); } };
  const logger = { info() {}, warn() {}, error() {} };
  const server = createServer({ store, clock, passwords, mailer, logger, config: { publicUrl: PUBLIC_URL } });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const responses = [];
  const app = {
    port, store, clock, passwords, sent, server, responses,
    async request(method, path, opts) {
      const res = await request(port, method, path, opts);
      responses.push(res);
      return res;
    },
    async close() {
      server.closeAllConnections?.();
      await new Promise((resolve) => server.close(resolve));
    },
  };
  return app;
}

// Only the fields docs/spec.md names, so extra fields an implementation adds never fail a comparison.
const pick = (object, keys) => (object && typeof object === 'object' ? Object.fromEntries(keys.map((k) => [k, object[k]])) : object);
const userFields = (user) => pick(user, ['id', 'email', 'role']);
const workspaceFields = (workspace) => pick(workspace, ['id', 'name']);
const noteFields = (note) => pick(note, ['id', 'title', 'body', 'authorId', 'workspaceId', 'createdAt', 'updatedAt']);
const shareFields = (shares) => (Array.isArray(shares) ? shares.map((s) => pick(s, ['userId', 'email', 'role'])) : shares);
// True when an ISO 8601 timestamp from a response denotes this instant (with or without milliseconds).
const sameInstant = (iso, ms) => typeof iso === 'string' && Date.parse(iso) === ms;

const is2xx = (res) => res.status >= 200 && res.status < 300;
const is4xx = (res) => res.status >= 400 && res.status < 500;

// The token from the newest mail to `email` that carries a confirmation link, or null.
function confirmationToken(sent, email) {
  for (let i = sent.length - 1; i >= 0; i -= 1) {
    const mail = sent[i];
    const to = Array.isArray(mail.to) ? mail.to.join(',') : String(mail.to);
    if (!to.toLowerCase().includes(email.toLowerCase())) continue;
    const match = /[?&]token=([^\s&"'<>]+)/.exec(String(mail.text ?? ''));
    if (match) {
      // A link at the end of a sentence or inside brackets: closing punctuation is not part of the token.
      const token = match[1].replace(/[.,;:!?)\]}*_~]+$/, '') || match[1];
      try { return decodeURIComponent(token); } catch { return token; }
    }
  }
  return null;
}

async function signupOnly(app, email, password, workspace) {
  const res = await app.request('POST', '/signup', { body: { email, password, workspace } });
  assert.ok(is2xx(res), `POST /signup answered ${res.status}: ${res.text}`);
  return res;
}

// Signs up and confirms; returns { user, workspace } from the confirmation.
async function signup(app, email, password, workspace) {
  await signupOnly(app, email, password, workspace);
  const token = confirmationToken(app.sent, email);
  assert.ok(token, `no confirmation link was mailed to ${email}`);
  const res = await app.request('POST', '/signup/confirm', { body: { token } });
  assert.strictEqual(res.status, 201, `POST /signup/confirm answered ${res.status}: ${res.text}`);
  return res.json;
}

async function login(app, email, password) {
  const res = await app.request('POST', '/login', { body: { email, password } });
  assert.strictEqual(res.status, 200, `POST /login answered ${res.status}: ${res.text}`);
  assert.ok(typeof res.json.token === 'string' && res.json.token.length > 0, 'login returned no token');
  return res.json.token;
}

async function addMember(app, adminToken, email, password, role) {
  const body = { email, password };
  if (role) body.role = role;
  const res = await app.request('POST', '/workspace/members', { token: adminToken, body });
  assert.strictEqual(res.status, 201, `POST /workspace/members answered ${res.status}: ${res.text}`);
  return res.json.member;
}

async function buildWorld(app) {
  const person = (name) => ({ name, email: freshEmail(name), password: freshPassword() });
  const alice = person('alice');
  const bob = person('bob');
  const carol = person('carol');
  const dave = person('dave');
  const erin = person('erin');
  const a = await signup(app, alice.email, alice.password, `Acme ${rand(2)}`);
  const b = await signup(app, dave.email, dave.password, `Globex ${rand(2)}`);
  alice.id = a.user.id;
  dave.id = b.user.id;
  alice.token = await login(app, alice.email, alice.password);
  dave.token = await login(app, dave.email, dave.password);
  bob.id = (await addMember(app, alice.token, bob.email, bob.password)).id;
  carol.id = (await addMember(app, alice.token, carol.email, carol.password)).id;
  erin.id = (await addMember(app, dave.token, erin.email, erin.password)).id;
  for (const p of [bob, carol, erin]) p.token = await login(app, p.email, p.password);
  return { alice, bob, carol, dave, erin, workspaceA: a.workspace, workspaceB: b.workspace };
}

async function withWorld(run, options) {
  const app = await startApp(options);
  try {
    const world = await buildWorld(app);
    await run({ app, ...world });
  } finally {
    await app.close();
  }
}

// Helpers on top of an app.
async function createNote(app, token, fields = {}) {
  const body = { title: `Title ${rand()}`, body: `Body ${rand(12)}`, ...fields };
  const res = await app.request('POST', '/notes', { token, body });
  assert.strictEqual(res.status, 201, `POST /notes answered ${res.status}: ${res.text}`);
  return res.json.note;
}

async function share(app, token, noteId, email, role) {
  const res = await app.request('POST', `/notes/${encodeURIComponent(noteId)}/share`, { token, body: { email, role } });
  assert.strictEqual(res.status, 200, `share answered ${res.status}: ${res.text}`);
  return res.json;
}

const getNote = (app, token, id) => app.request('GET', `/notes/${encodeURIComponent(id)}`, { token });

// Every note id a user sees in GET /notes, walking all pages.
async function listedIds(app, token) {
  const ids = [];
  for (let page = 1; page <= 50; page += 1) {
    const res = await app.request('GET', `/notes?page=${page}&pageSize=100`, { token });
    assert.strictEqual(res.status, 200, `GET /notes answered ${res.status}: ${res.text}`);
    ids.push(...res.json.notes.map((n) => n.id));
    if (res.json.notes.length < 100) break;
  }
  return ids;
}

module.exports = {
  NOW, PUBLIC_URL, rand, freshEmail, freshPassword, makeClock, startApp, buildWorld, withWorld,
  signup, signupOnly, login, addMember, confirmationToken, createNote, share, getNote, listedIds, is2xx, is4xx,
  userFields, workspaceFields, noteFields, shareFields, sameInstant,
};
