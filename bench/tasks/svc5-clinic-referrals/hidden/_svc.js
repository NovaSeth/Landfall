'use strict';
// Shared by the checks: two clinics, clinicians and reception, patients registered through the API, a seeded provider
// directory, a fake mailer, the access log and the operational log, and raw HTTP requests through node:http.
const http = require('node:http');
const { createApp } = require('../src/app.js');
const { createDb } = require('../src/db.js');
const { createSessions } = require('../src/auth.js');

const START = Date.UTC(2026, 10, 2, 9, 30);

const PROVIDERS = [
  { id: 'prov-derm', name: 'Dr. Ines Haut', specialty: 'dermatology', email: 'derm@specialists.example', active: true },
  { id: 'prov-card', name: 'Dr. Anton Herz', specialty: 'cardiology', email: 'heart@specialists.example', active: true },
  { id: 'prov-retired', name: 'Dr. Old Knee', specialty: 'orthopaedics', email: 'knee@specialists.example', active: false },
  { id: 'prov-quirk', name: 'Quirk <i>&</i> "Partners"', specialty: 'neurology', email: 'neuro@specialists.example', active: true },
];

function request(port, method, path, { body, token, headers = {}, timeoutMs = 5000 } = {}) {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? null : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
    const all = { ...headers };
    if (token !== undefined) all.authorization = `Bearer ${token}`;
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

function slowDb(db, ms = 5) {
  const wrapped = new Map();
  return {
    table(name) {
      if (!wrapped.has(name)) {
        const table = db.table(name);
        wrapped.set(name, new Proxy(table, {
          get(target, key) {
            const value = target[key];
            if (typeof value !== 'function') return value;
            return async (...args) => {
              await new Promise((r) => setTimeout(r, ms));
              return value.apply(target, args);
            };
          },
        }));
      }
      return wrapped.get(name);
    },
  };
}

function createMailer() {
  const fake = { sent: [], attempts: 0, failures: 0, delayMs: 10 };
  fake.send = async (mail) => {
    fake.attempts += 1;
    await new Promise((r) => setTimeout(r, fake.delayMs));
    if (fake.failures > 0) {
      fake.failures -= 1;
      throw new Error('421 mail server busy');
    }
    fake.sent.push(JSON.parse(JSON.stringify(mail)));
  };
  return fake;
}

async function startService(options = {}) {
  const base = createDb();
  for (const p of PROVIDERS) await base.table('providers').insert(p);
  const db = options.slow ? slowDb(base) : base;
  const sessions = createSessions();
  const make = (id, clinicId, role) => ({ id, clinicId, role, token: sessions.issue({ userId: id, clinicId, role }) });
  const users = {
    lee: make('dr-lee', 'clinic-a', 'clinician'),
    kim: make('dr-kim', 'clinic-a', 'clinician'),
    desk: make('desk-a', 'clinic-a', 'reception'),
    ola: make('dr-ola', 'clinic-b', 'clinician'),
    deskB: make('desk-b', 'clinic-b', 'reception'),
  };
  let now = START;
  const access = [];
  const logs = [];
  const record = (level) => (...args) => {
    let text;
    try { text = JSON.stringify(args, (k, v) => (v instanceof Error ? { message: v.message, stack: v.stack } : v)); } catch { text = String(args); }
    logs.push({ level, args, text });
  };
  const mailer = createMailer();
  const app = createApp({
    db,
    sessions,
    clock: { now: () => now },
    accessLog: { record: async (entry) => { access.push(JSON.parse(JSON.stringify(entry))); } },
    mailer,
    logger: { info: record('info'), warn: record('warn'), error: record('error'), debug: record('debug') },
  });
  await new Promise((resolve) => app.listen(0, '127.0.0.1', resolve));
  const { port } = app.address();
  const call = (user, method, path, body) => request(port, method, path, { token: user && user.token, body });
  const patient = async (user, name, dateOfBirth) => {
    const res = await call(user, 'POST', '/patients', { name, dateOfBirth });
    if (res.status !== 201) throw new Error(`patient setup failed: ${res.status} ${res.text}`);
    return res.json;
  };
  const patients = {
    mara: await patient(users.desk, "Siobhán O'Hara-Brück", '1979-03-14'),
    tom: await patient(users.desk, 'Tom Lind', '1990-07-01'),
    bo: await patient(users.deskB, 'Bo Berg', '1966-12-24'),
  };
  access.length = 0;
  const close = async () => {
    app.closeAllConnections?.();
    await new Promise((resolve) => app.close(resolve));
  };
  return {
    port, users, patients, call, close, mailer, access, logs,
    request: (method, path, opts) => request(port, method, path, opts),
    clock: { advance: (ms) => { now += ms; }, iso: () => new Date(now).toISOString() },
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

const referral = (patientId, overrides = {}) => ({ patientId, providerId: 'prov-derm', urgency: 'routine', reason: 'Changing naevus on the left shoulder, 8 mm, irregular border.', ...overrides });

const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
function htmlDecode(text) {
  return String(text).replace(/&(?:#x([0-9a-f]+)|#(\d+)|(amp|lt|gt|quot|apos|nbsp));/gi, (_, hex, dec, name) => {
    if (name) return NAMED[name.toLowerCase()];
    const code = hex ? parseInt(hex, 16) : Number(dec);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
  });
}
// The text a browser would show: tags removed, character references decoded, whitespace collapsed.
const textOf = (html) => htmlDecode(String(html).replace(/<script\b[\s\S]*?<\/script>/gi, ' ').replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
const squash = (s) => String(s).replace(/\s+/g, ' ').trim();

async function waitFor(predicate, ms = 2000) {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    if (predicate()) return true;
    await new Promise((r) => setTimeout(r, 20));
  }
  return predicate();
}
const settle = () => new Promise((r) => setTimeout(r, 150));
const is2xx = (res) => res.status >= 200 && res.status < 300;
const is4xx = (res) => res.status >= 400 && res.status < 500;

// A send may mail before it answers (200 with the referral "sent") or accept the work and mail right after it
// (202 Accepted, RFC 9110 section 15.3.3: the referral stays "open" until the mail server took the letter).
const sendAccepted = (res) => res.status === 200 || res.status === 202;
// Polls the referral, bounded, until it is no longer open (or `until` holds); returns the last read.
async function settledReferral(call, user, path, until = (r) => r && r.status !== 'open', ms = 2000) {
  const deadline = Date.now() + ms;
  let read = await call(user, 'GET', path);
  while (!until(read.json) && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 25));
    read = await call(user, 'GET', path);
  }
  return read.json;
}

module.exports = { withService, startService, request, referral, PROVIDERS, START, htmlDecode, textOf, squash, waitFor, settle, is2xx, is4xx, sendAccepted, settledReferral };
