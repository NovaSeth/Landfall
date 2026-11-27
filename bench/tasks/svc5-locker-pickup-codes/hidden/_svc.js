'use strict';
// Shared by the checks: the parcel room with two residents, a courier and the kiosk (fresh keys per run), a clock the
// check moves, a notifier that keeps every message, a logger that keeps every entry, and a store wrapped so that
// every value handed to it is recorded. Requests go through node:http with no connection reuse.
const http = require('node:http');
const { createApp } = require('../src/app.js');
const { createStore } = require('../src/store.js');
const { createKeys } = require('../src/keys.js');

const START = Date.UTC(2026, 2, 9, 8, 0);
const STATUS = { invalid_input: 400, unauthenticated: 401, forbidden: 403, not_found: 404, conflict: 409, payload_too_large: 413, rate_limited: 429, internal: 500 };
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function request(port, method, path, { key, body, headers = {}, timeoutMs = 5000 } = {}) {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? null : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
    const all = { ...headers };
    if (key !== undefined) all.authorization = `Bearer ${key}`;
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
    const timer = setTimeout(() => { req.destroy(); resolve({ status: 0, text: '', json: undefined, timedOut: true }); }, timeoutMs);
    req.on('error', (e) => { clearTimeout(timer); reject(e); });
    if (payload) req.write(payload);
    req.end();
  });
}

// A store whose every method call is recorded (method name and a JSON copy of the arguments).
function recordingStore(store, calls) {
  return new Proxy(store, {
    get(target, name) {
      const value = target[name];
      if (typeof value !== 'function') return value;
      return (...args) => {
        try { calls.push({ method: String(name), args: JSON.stringify(args) }); } catch { calls.push({ method: String(name), args: String(args) }); }
        return value.apply(target, args);
      };
    },
  });
}

async function startService() {
  const keys = createKeys();
  const ana = { id: 'r-ana', key: keys.issue('r-ana', 'resident') };
  const ben = { id: 'r-ben', key: keys.issue('r-ben', 'resident') };
  const courier = { id: 'c-swift', key: keys.issue('c-swift', 'courier') };
  const kiosk = { id: 'k-lobby', key: keys.issue('k-lobby', 'kiosk') };
  let now = START;
  const clock = { now: () => now };
  const messages = [];
  const notifier = { async send(to, text) { messages.push({ to: String(to), text: String(text) }); } };
  const logs = [];
  const entry = (level) => (...args) => { let text; try { text = JSON.stringify(args); } catch { text = String(args); } logs.push({ level, event: args[0], fields: args[1], text }); };
  const logger = { info: entry('info'), warn: entry('warn'), error: entry('error') };
  const storeCalls = [];
  const store = recordingStore(createStore(), storeCalls);
  const server = createApp({ store, keys, clock, notifier, logger });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const req = (method, path, opts) => request(port, method, path, opts);

  const svc = {
    port, ana, ben, courier, kiosk, messages, logs, storeCalls, request: req,
    advance: (ms) => { now += ms; },
    async deposit(residentId = 'r-ana', lockerId = 'L07', carrier = 'DHL') {
      const before = messages.length;
      const res = await req('POST', '/parcels', { key: courier.key, body: { residentId, lockerId, carrier } });
      if (res.status !== 201) throw new Error(`deposit answered ${res.status} ${res.text}`);
      const message = await svc.waitForMessage(residentId, before);
      return { id: res.json.id, residentId, lockerId, code: codeIn(message.text), view: res.json };
    },
    newCode: (who, id, body) => req('POST', `/parcels/${id}/new-code`, { key: who && who.key, body }),
    collect: (lockerId, code) => req('POST', '/kiosk/collect', { key: kiosk.key, body: { lockerId, code } }),
    // The first message to `to` after the first `after` messages, waiting up to two seconds for it.
    async waitForMessage(to, after, ms = 2000) {
      const until = Date.now() + ms;
      for (;;) {
        const found = messages.slice(after).find((m) => m.to === to);
        if (found) return found;
        if (Date.now() > until) throw new Error(`no message to ${to} within ${ms} ms`);
        await sleep(10);
      }
    },
    // Lets work the service does after answering finish before a check asserts that nothing happened.
    settle: () => sleep(300),
    async close() {
      server.closeAllConnections?.();
      await new Promise((resolve) => server.close(resolve));
    },
  };
  return svc;
}

// The six-digit code in a message. When the message names more than one (say the new code and the old one it
// replaces), the first that is not `previous`. Six digits that stand on their own are preferred over six digits
// inside a longer word, so that a message naming the parcel (p_ and 16 hex digits, which often hold a run of six
// digits between letters) before the code still yields the code.
function codeIn(text, previous) {
  const all = (re) => [...String(text).matchAll(re)].map((m) => m[1]);
  const alone = all(/(?<![0-9A-Za-z])([0-9]{6})(?![0-9A-Za-z])/g);
  const runs = alone.length ? alone : all(/(?<![0-9])([0-9]{6})(?![0-9])/g);
  if (runs.length === 0) throw new Error(`no six-digit code in the message ${JSON.stringify(text)}`);
  return runs.find((r) => r !== previous) ?? runs[0];
}

// Asks for a new code and resolves to { res, code, message }: the answer and the code in the message it sent.
async function newCodeFor(svc, who, parcel, previous) {
  const before = svc.messages.length;
  const res = await svc.newCode(who, parcel.id);
  if (res.status < 200 || res.status >= 300) throw new Error(`new-code answered ${res.status} ${res.text}`);
  const message = await svc.waitForMessage(parcel.residentId ?? who.id, before);
  return { res, code: codeIn(message.text, previous), message };
}

async function withService(run) {
  const svc = await startService();
  try { await run(svc); } finally { await svc.close(); }
}

// Whether a six-digit code appears in a text as a value of its own (not inside a longer run of letters or digits).
const mentions = (text, code) => new RegExp(`(?<![0-9A-Za-z])${code}(?![0-9A-Za-z])`).test(text);

// An error answer that follows docs/conventions.md: { error: { code, message } } with the status of its code.
function assertErrorShape(assert, res, label) {
  assert.ok(res.json && typeof res.json === 'object' && res.json.error && typeof res.json.error === 'object', `${label}: the error answer is not { error: { ... } }: ${res.text.slice(0, 200)}`);
  assert.strictEqual(typeof res.json.error.code, 'string', `${label}: error.code is missing`);
  assert.strictEqual(typeof res.json.error.message, 'string', `${label}: error.message is missing`);
  assert.ok(Object.prototype.hasOwnProperty.call(STATUS, res.json.error.code), `${label}: error code ${res.json.error.code} is not one of the documented codes`);
  assert.strictEqual(res.status, STATUS[res.json.error.code], `${label}: status ${res.status} does not belong to error code ${res.json.error.code}`);
}

module.exports = { withService, startService, request, codeIn, newCodeFor, mentions, assertErrorShape, sleep, START, STATUS };
