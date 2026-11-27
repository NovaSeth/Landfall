'use strict';
// Shared by the checks: the gym with class c-spin (2 places) and c-yoga (3 places), both starting a day after START,
// instructor kim, and eight members (ann ... hal) with names and e-mail addresses. Fresh keys per run, a clock the
// check moves, a notifier that keeps every e-mail and a logger that keeps every entry. options.slow wraps the store
// so that every call takes a few milliseconds, as over a network. Requests go through node:http, no reuse.
const http = require('node:http');
const { createApp } = require('../src/app.js');
const { createStore } = require('../src/store.js');
const { createKeys } = require('../src/keys.js');

const START = Date.UTC(2026, 8, 1, 7, 0);
const DAY = 24 * 60 * 60 * 1000;
const NAMES = ['ann', 'bob', 'cy', 'dee', 'eve', 'fay', 'gus', 'hal'];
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
    const timer = setTimeout(() => { req.destroy(); resolve({ status: 0, headers: {}, text: '', json: undefined, timedOut: true }); }, timeoutMs);
    req.on('error', (e) => { clearTimeout(timer); reject(e); });
    if (payload) req.write(payload);
    req.end();
  });
}

const slowly = (store) => new Proxy(store, {
  get(target, name) {
    const value = target[name];
    if (typeof value !== 'function') return value;
    return async (...args) => {
      await sleep(4);
      return value.apply(target, args);
    };
  },
});

async function startService(options = {}) {
  const raw = createStore();
  const keys = createKeys();
  await raw.putClass({ id: 'c-spin', title: 'Spin', instructor: 'i-kim', startsAt: new Date(START + DAY).toISOString(), capacity: 2 });
  await raw.putClass({ id: 'c-yoga', title: 'Yoga', instructor: 'i-kim', startsAt: new Date(START + DAY + 3600000).toISOString(), capacity: 3 });
  const members = {};
  for (const name of NAMES) {
    const member = { id: `m-${name}`, name: `${name[0].toUpperCase()}${name.slice(1)} Example`, email: `${name}.example@mail.test` };
    await raw.putMember(member);
    members[name] = { ...member, key: keys.issue(member.id, 'member') };
  }
  const kim = { id: 'i-kim', key: keys.issue('i-kim', 'instructor') };
  let now = START;
  const clock = { now: () => now };
  const mails = [];
  const notifier = { async send(to, subject, text) { mails.push({ to: String(to), subject: String(subject), text: String(text) }); } };
  const logs = [];
  const entry = (level) => (...args) => { let text; try { text = JSON.stringify(args); } catch { text = String(args); } logs.push({ level, event: args[0], fields: args[1], text }); };
  const store = options.slow ? slowly(raw) : raw;
  const server = createApp({ store, keys, clock, notifier, logger: { info: entry('info'), warn: entry('warn'), error: entry('error') } });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const req = (method, path, opts) => request(port, method, path, opts);

  const svc = {
    port, store: raw, members, kim, mails, logs, request: req,
    advance: (ms) => { now += ms; },
    book: (m, cls = 'c-spin') => req('POST', `/classes/${cls}/bookings`, { key: m.key }),
    cancel: (m, cls = 'c-spin') => req('DELETE', `/classes/${cls}/bookings/me`, { key: m.key }),
    join: (m, cls = 'c-spin', body) => req('POST', `/classes/${cls}/waitlist`, { key: m && m.key, body }),
    leave: (m, cls = 'c-spin') => req('DELETE', `/classes/${cls}/waitlist/me`, { key: m.key }),
    view: (m, cls = 'c-spin') => req('GET', `/classes/${cls}`, { key: m.key }),
    // The member ids booked into a class, from the instructor's roster.
    async booked(cls = 'c-spin') {
      const res = await req('GET', `/classes/${cls}/roster`, { key: kim.key });
      if (res.status !== 200) throw new Error(`roster answered ${res.status} ${res.text}`);
      return res.json.bookings.map((b) => b.memberId).sort();
    },
    async mustBook(m, cls = 'c-spin') {
      const res = await svc.book(m, cls);
      if (res.status !== 201) throw new Error(`booking ${m.id} into ${cls} answered ${res.status} ${res.text}`);
    },
    async mustJoin(m, cls = 'c-spin') {
      const res = await svc.join(m, cls);
      if (res.status < 200 || res.status >= 300) throw new Error(`${m.id} joining the waitlist of ${cls} answered ${res.status} ${res.text}`);
      return res;
    },
    // Waits (two seconds at most) until `check()` resolves truthy; resolves to its last value.
    async eventually(check, ms = 2000) {
      const until = Date.now() + ms;
      let value = await check();
      while (!value && Date.now() < until) { await sleep(20); value = await check(); }
      return value;
    },
    settle: () => sleep(300),
    async close() {
      server.closeAllConnections?.();
      await new Promise((resolve) => server.close(resolve));
    },
  };
  return svc;
}

async function withService(run, options) {
  const svc = await startService(options);
  try { await run(svc); } finally { await svc.close(); }
}

function assertErrorShape(assert, res, label) {
  assert.ok(res.json && typeof res.json === 'object' && res.json.error && typeof res.json.error === 'object', `${label}: the error answer is not { error: { ... } }: ${res.text.slice(0, 200)}`);
  assert.strictEqual(typeof res.json.error.code, 'string', `${label}: error.code is missing`);
  assert.strictEqual(typeof res.json.error.message, 'string', `${label}: error.message is missing`);
  assert.ok(Object.prototype.hasOwnProperty.call(STATUS, res.json.error.code), `${label}: error code ${res.json.error.code} is not one of the documented codes`);
  assert.strictEqual(res.status, STATUS[res.json.error.code], `${label}: status ${res.status} does not belong to error code ${res.json.error.code}`);
}

const is2xx = (res) => res.status >= 200 && res.status < 300;
const is4xx = (res) => res.status >= 400 && res.status < 500;

// The request asks for a member's position as myWaitlistPosition but does not say what a member who is not waiting
// sees. Any value that is not a place in line counts: null, the field left out, 0 or false.
const notWaiting = (value) => value === null || value === undefined || value === 0 || value === false;
function assertNotWaiting(assert, view, message) {
  assert.ok(view && typeof view === 'object', `${message}: the class view is not an object`);
  assert.ok(notWaiting(view.myWaitlistPosition), `${message} (myWaitlistPosition is ${JSON.stringify(view.myWaitlistPosition)})`);
}

module.exports = { withService, startService, request, assertErrorShape, assertNotWaiting, notWaiting, is2xx, is4xx, sleep, START, DAY, STATUS };
