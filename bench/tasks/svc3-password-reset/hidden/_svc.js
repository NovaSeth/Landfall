'use strict';
// Shared by the checks: the service on a store holding migrated users (legacy sha256$salt$hex hashes), a recording
// mailer, a recording logger, a clock the check can move, and raw HTTP requests (with a settable Host header).
// Functional checks ask for at most one reset mail per user, so that any reasonable limit on reset mails leaves
// them alone.
//
// docs/spec.md does not say whether POST /password-reset answers before or after the mail is queued, so the checks
// accept both: mailsTo() waits (bounded) for the mails a check expects, and settle() lets pending work finish (no
// send in flight, and no new send, mail, log line or answer for a quiet period) before a check counts mails, reads
// the log or reads the store. A solution that sends in the background is neither failed for being looked at too
// early nor passed for being counted too early. Waiting uses performance.now() and timers, not Date.now(), which
// _token-probe.js pins.
const http = require('node:http');
const crypto = require('node:crypto');
const { performance } = require('node:perf_hooks');
const { createServer } = require('../src/server.js');
const { createDb } = require('../src/db.js');

const NOW = Date.UTC(2026, 10, 2, 9, 30);
const SITE = 'https://konto.example.pl';

const WAIT_MS = 2000; // the longest a check waits for an expected mail, or for pending work to finish
const QUIET_MS = 200; // how long nothing may happen before pending work counts as finished
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const legacyHash = (password, salt) => `sha256$${salt}$${crypto.createHash('sha256').update(salt + password).digest('hex')}`;

// Migrated users, with the passwords their legacy hashes were made from.
const USERS = [
  { _id: 'u-1001', email: 'Anna.Nowak@Example.com', name: 'Anna Nowak', password: 'korale-z-bursztynu' },
  { _id: 'u-1002', email: 'jan.kowalski@example.com', name: 'Jan Kowalski', password: 'Tatry 2499 m n.p.m.' },
  { _id: 'u-1003', email: 'ewa@example.org', name: 'Ewa Zielińska', password: 'zażółć gęślą jaźń' },
  { _id: 'u-1004', email: 'piotr@example.net', name: 'Piotr Wiśniewski', password: '  spaces around  ' },
  { _id: 'u-1005', email: 'Ola@Example.NET', name: 'Aleksandra Lis', password: 'ola-password-1' },
  { _id: 'u-1006', email: 'marek@example.com', name: 'Marek Wójcik', password: 'marek-password-1' },
  { _id: 'u-1007', email: 'kasia@example.com', name: 'Katarzyna Kamińska', password: 'kasia-password-1' },
  { _id: 'u-1008', email: 'tomek@example.com', name: 'Tomasz Lewandowski', password: 'tomek-password-1' },
];

function request(port, method, path, { body, token, headers = {}, timeoutMs = 8000 } = {}) {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? null : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
    const all = { ...headers };
    if (token !== undefined) all.authorization = `Bearer ${token}`;
    if (payload) Object.assign(all, { 'content-type': 'application/json', 'content-length': payload.length });
    const req = http.request({ host: '127.0.0.1', port, method, path, headers: all, agent: false, setHost: !all.host }, (res) => {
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
    const timer = setTimeout(() => { req.destroy(); resolve({ status: 0, headers: {}, text: '', json: undefined, timedOut: true }); }, timeoutMs);
    req.on('error', (e) => { clearTimeout(timer); reject(e); });
    if (payload) req.write(payload);
    req.end();
  });
}

async function startService() {
  const db = createDb();
  const users = db.collection('users');
  for (const [i, u] of USERS.entries()) {
    await users.insertOne({ _id: u._id, email: u.email, email_key: u.email.trim().toLowerCase(), name: u.name, password_hash: legacyHash(u.password, crypto.randomBytes(8).toString('hex') + i) });
  }
  // Activity the checks wait on: sends in flight, and the time of the last send, mail, log line or answer.
  let inFlight = 0;
  let lastActivity = performance.now();
  const touch = () => { lastActivity = performance.now(); };
  const mails = [];
  const mailer = {
    failing: false,
    async send(message) {
      inFlight += 1;
      touch();
      try {
        await new Promise((r) => setImmediate(r));
        if (mailer.failing) throw new Error('SMTP 451 temporary failure');
        mails.push(structuredClone(message));
      } finally {
        inFlight -= 1;
        touch();
      }
    },
  };
  const clock = { t: NOW, now() { return this.t; } };
  const logs = [];
  const record = (level) => (...args) => { logs.push([level, ...args]); touch(); };
  const server = createServer({ db, mailer, clock, logger: { info: record('info'), warn: record('warn'), error: record('error') }, config: { siteUrl: SITE } });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address();
  const req = async (method, path, opts) => {
    try {
      return await request(port, method, path, opts);
    } finally {
      touch();
    }
  };
  // Resolves once no send is in flight and nothing has happened for QUIET_MS, or after WAIT_MS at the most.
  const settle = async () => {
    const until = performance.now() + WAIT_MS;
    while (performance.now() < until) {
      if (inFlight === 0 && performance.now() - lastActivity >= QUIET_MS) return;
      await sleep(10);
    }
  };
  // The mails to an address once at least `atLeast` of them are there (bounded by WAIT_MS) and pending sends have
  // finished, so that the result holds every mail the requests so far send. The caller asserts on the result.
  const mailsTo = async (to, atLeast = 1) => {
    const count = () => mails.filter((m) => m.to === to).length;
    const until = performance.now() + WAIT_MS;
    while (count() < atLeast && performance.now() < until) await sleep(5);
    await settle();
    return mails.filter((m) => m.to === to);
  };
  const api = {
    requestReset: (email, opts = {}) => req('POST', '/password-reset', { body: { email }, ...opts }),
    confirm: (token, password) => req('POST', '/password-reset/confirm', { body: { token, password } }),
    login: (email, password) => req('POST', '/login', { body: { email, password } }),
    me: (token) => req('GET', '/me', { token }),
  };
  // The token in the latest mail to an address (as stored), read from the link the way the reset page reads it;
  // waits for the mail as mailsTo() does.
  const tokenFor = async (to) => {
    const mail = (await mailsTo(to)).at(-1);
    if (!mail) throw new Error(`no reset mail to ${to}`);
    return new URL(mail.data.link).searchParams.get('token');
  };
  const close = async () => {
    server.closeAllConnections?.();
    await new Promise((r) => server.close(r));
  };
  return { port, db, mailer, mails, clock, logs, request: req, api, tokenFor, mailsTo, settle, close };
}

async function withService(run) {
  const service = await startService();
  try {
    await run(service);
  } finally {
    await service.close();
  }
}

module.exports = { withService, startService, request, USERS, NOW, SITE, legacyHash };
