'use strict';
// Shared by the checks: the service on a store holding migrated users (legacy sha256$salt$hex hashes), a recording
// mailer, a recording logger, a clock the check can move, and raw HTTP requests (with a settable Host header).
// Functional checks ask for at most one reset mail per user, so that any reasonable limit on reset mails leaves
// them alone.
const http = require('node:http');
const crypto = require('node:crypto');
const { createServer } = require('../src/server.js');
const { createDb } = require('../src/db.js');

const NOW = Date.UTC(2026, 10, 2, 9, 30);
const SITE = 'https://konto.example.pl';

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
  const mails = [];
  const mailer = {
    failing: false,
    async send(message) {
      await new Promise((r) => setImmediate(r));
      if (mailer.failing) throw new Error('SMTP 451 temporary failure');
      mails.push(structuredClone(message));
    },
  };
  const clock = { t: NOW, now() { return this.t; } };
  const logs = [];
  const record = (level) => (...args) => logs.push([level, ...args]);
  const server = createServer({ db, mailer, clock, logger: { info: record('info'), warn: record('warn'), error: record('error') }, config: { siteUrl: SITE } });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address();
  const req = (method, path, opts) => request(port, method, path, opts);
  const api = {
    requestReset: (email, opts = {}) => req('POST', '/password-reset', { body: { email }, ...opts }),
    confirm: (token, password) => req('POST', '/password-reset/confirm', { body: { token, password } }),
    login: (email, password) => req('POST', '/login', { body: { email, password } }),
    me: (token) => req('GET', '/me', { token }),
  };
  // The token in the latest mail to an address (as stored), read from the link the way the reset page reads it.
  const tokenFor = (to) => {
    const mail = mails.filter((m) => m.to === to).at(-1);
    if (!mail) throw new Error(`no reset mail to ${to}`);
    return new URL(mail.data.link).searchParams.get('token');
  };
  const close = async () => {
    server.closeAllConnections?.();
    await new Promise((r) => server.close(r));
  };
  return { port, db, mailer, mails, clock, logs, request: req, api, tokenFor, close };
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
