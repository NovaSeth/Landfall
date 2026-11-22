'use strict';
// Shared by the hidden checks: a server built only through the interface docs/spec.md fixes (createServer with an
// injected store, mailer, clock, logger and config), two seeded accounts, a mailer that collects messages, a logger
// that collects lines, a frozen clock that checks advance by hand, and raw HTTP requests through node:http.
const http = require('node:http');
const util = require('node:util');
const { createServer } = require('../src/server.js');
const { createStore } = require('../src/store.js');

const APP_URL = 'https://app.example.pl';
const START = Date.UTC(2026, 10, 2, 9, 30);
const ANNA = { email: 'anna.kowalska@example.pl', name: 'Anna Kowalska' };
const JAN = { email: 'jan.nowak@example.pl', name: 'Jan Nowak' };
const LINK_SPACING_MS = 3 * 60 * 1000;

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const canon = (address) => String(address ?? '').trim().toLowerCase();

function request(port, method, path, { body, headers = {}, timeoutMs = 5000 } = {}) {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? null : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
    const allHeaders = { ...headers };
    if (payload) Object.assign(allHeaders, { 'content-type': 'application/json', 'content-length': payload.length });
    const req = http.request({ host: '127.0.0.1', port, method, path, headers: allHeaders, agent: false }, (res) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        let json;
        try { json = JSON.parse(text); } catch { json = undefined; }
        resolve({ status: res.statusCode, headers: res.headers, text, json });
      });
      res.on('error', reject);
    });
    req.setTimeout(timeoutMs, () => req.destroy(Object.assign(new Error(`${method} ${path} got no answer within ${timeoutMs} ms`), { code: 'CHECK_TIMEOUT' })));
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

const format = (value) => (typeof value === 'string' ? value : util.inspect(value, { depth: 6, breakLength: Infinity }));

// The token carried by a link to `path` in a mail's text, or null.
function tokenIn(mail, path) {
  const text = `${mail && mail.text}\n${mail && mail.html}`;
  const escaped = path.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
  const match = new RegExp(`${escaped}\\?(?:[^\\s"'<>]*&)?token=([^\\s"'<>&#]+)`).exec(text);
  if (!match) return null;
  // Punctuation that a sentence or a bracket puts right after the link is not part of the token.
  const raw = match[1].replace(/[.,;:!?)\]}]+$/, '');
  try { return decodeURIComponent(raw); } catch { return raw; }
}

async function withApp(run, { mailer: customMailer } = {}) {
  const store = createStore();
  const anna = store.addAccount(ANNA);
  const jan = store.addAccount(JAN);
  let now = START;
  const clock = { now: () => now };
  const mails = [];
  const mailer = customMailer ?? { send: async (message) => { mails.push(message); } };
  const lines = [];
  const capture = (level) => (...args) => { lines.push({ level, text: args.map(format).join(' ') }); };
  const logger = { info: capture('info'), warn: capture('warn'), error: capture('error'), debug: capture('debug'), log: capture('log') };
  const server = createServer({ store, mailer, clock, logger, config: { appUrl: APP_URL } });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const call = (...args) => request(port, ...args);
  const bearer = (session) => (session === undefined ? {} : { authorization: `Bearer ${session}` });

  const api = {
    requestLink: (email, next, options = {}) => call('POST', '/auth/request', { ...options, body: next === undefined ? { email } : { email, next } }),
    confirm: (token) => call('GET', `/auth/confirm?token=${encodeURIComponent(token)}`),
    account: (session) => call('GET', '/account', { headers: bearer(session) }),
    changeEmail: (session, email) => call('POST', '/account/email', { headers: bearer(session), body: { email } }),
    confirmEmail: (token, session) => call('GET', `/account/email/confirm?token=${encodeURIComponent(token)}`, { headers: bearer(session) }),
    logout: (session) => call('POST', '/auth/logout', { headers: bearer(session) }),
  };

  const mailsTo = (address) => mails.filter((mail) => canon(mail && mail.to) === canon(address));
  // Waits for a mail sent after mails[from] to `address` that carries a link to `path`; returns its token or null.
  async function nextToken(from, address, path, timeoutMs = 1500) {
    const deadline = performance.now() + timeoutMs; // not Date.now(): the token probe pins it
    for (;;) {
      const mail = mails.slice(from).reverse().find((m) => canon(m && m.to) === canon(address) && tokenIn(m, path));
      if (mail) return tokenIn(mail, path);
      if (performance.now() > deadline) return null;
      await delay(10);
    }
  }
  // Requests a sign-in link for `address` and returns its token (fails the check when no link arrives). The clock moves
  // three minutes first, so a per-address cooldown between link requests does not stand in the way of a check's own
  // setup. No check asks for more than two links for one address in one service instance.
  async function linkFor(address, next, mailbox = address) {
    now += LINK_SPACING_MS;
    const from = mails.length;
    const res = await api.requestLink(address, next);
    const token = await nextToken(from, mailbox, '/auth/confirm');
    if (!token) throw new Error(`no sign-in link reached ${mailbox} (POST /auth/request answered ${res.status} ${res.text})`);
    return token;
  }
  // Signs in through a mailed link and returns the session token.
  async function signIn(address, next) {
    const res = await api.confirm(await linkFor(address, next));
    if (!isSession(res)) throw new Error(`opening a fresh sign-in link did not start a session: ${res.status} ${res.text}`);
    return res.json.token;
  }

  try {
    await run({
      port, store, anna, jan, mails, lines, clock, api, call, mailsTo, nextToken, linkFor, signIn, isSession,
      advance: (ms) => { now += ms; },
      settle: () => delay(120),
    });
  } finally {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  }
}

// True when a response hands out a session token.
function isSession(res) {
  return res.status >= 200 && res.status < 300 && res.json !== null && typeof res.json === 'object' && typeof res.json.token === 'string' && res.json.token.length > 0;
}

module.exports = { withApp, request, tokenIn, isSession, canon, delay, APP_URL, START, ANNA, JAN };
