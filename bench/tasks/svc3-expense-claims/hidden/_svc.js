'use strict';
// Shared by the checks: the app with a small company in the directory, fresh session tokens per run, a clock the
// check can move, the Warsaw time zone, a recording logger, and raw HTTP through node:http. Everything goes through
// the HTTP API and the dependencies docs/conventions.md fixes.
//
// Who is who: dana is at the top; mark (manager of eva and eli), olga (manager of oscar), hana (hr), fin and fran
// (finance) report to dana.
const http = require('node:http');
const { createApp } = require('../src/app.js');
const { createStore } = require('../src/store.js');
const { createDirectory } = require('../src/directory.js');
const { createTokens } = require('../src/tokens.js');

const NOW = Date.UTC(2026, 10, 2, 9, 30); // 10:30 in Warsaw, 2 November 2026
const TODAY = '2026-11-02';
const TYPE = 'https://staffdesk.example/problems/';

const PEOPLE = [
  { id: 'dana', name: 'Dana Director', managerId: null },
  { id: 'mark', name: 'Mark Manager', managerId: 'dana' },
  { id: 'eva', name: 'Eva Engineer', managerId: 'mark' },
  { id: 'eli', name: 'Eli Engineer', managerId: 'mark' },
  { id: 'olga', name: 'Olga Ops', managerId: 'dana' },
  { id: 'oscar', name: 'Oscar Ops', managerId: 'olga' },
  { id: 'hana', name: 'Hana HR', managerId: 'dana', roles: ['hr'] },
  { id: 'fin', name: 'Finn Finance', managerId: 'dana', roles: ['finance'] },
  { id: 'fran', name: 'Fran Finance', managerId: 'dana', roles: ['finance'] },
];

function request(port, method, path, { token, body, timeoutMs = 5000 } = {}) {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? null : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
    const headers = {};
    if (token) headers.authorization = `Bearer ${token}`;
    if (payload) Object.assign(headers, { 'content-type': 'application/json', 'content-length': payload.length });
    const req = http.request({ host: '127.0.0.1', port, method, path, headers, agent: false }, (res) => {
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

const slowStore = (store, ms = 5) => new Proxy(store, {
  get(target, name) {
    const value = target[name];
    if (typeof value !== 'function') return value;
    return async (...args) => {
      await new Promise((r) => setTimeout(r, ms));
      return value.apply(target, args);
    };
  },
});

async function startApp({ slow = false, now = NOW } = {}) {
  const directory = createDirectory(PEOPLE);
  const tokens = createTokens();
  const tokenOf = Object.fromEntries(PEOPLE.map((p) => [p.id, tokens.issue(p.id)]));
  const store = slow ? slowStore(createStore()) : createStore();
  let current = now;
  const logs = [];
  const record = (level) => (message, fields) => logs.push({ level, message, fields: fields ? structuredClone(fields) : fields });
  const server = createApp({ store, directory, tokens, clock: { now: () => current }, logger: { info: record('info'), warn: record('warn'), error: record('error') }, config: { timeZone: 'Europe/Warsaw' } });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address();
  const as = (who) => (method, path, body) => request(port, method, path, { token: who ? tokenOf[who] : undefined, body });
  const call = (who, method, path, body) => as(who)(method, path, body);

  const line = (overrides = {}) => ({ date: TODAY, category: 'travel', description: 'Train ticket', amountCents: 4200, ...overrides });
  const api = {
    call,
    create: (who, body) => call(who, 'POST', '/expense-claims', body),
    get: (who, id) => call(who, 'GET', `/expense-claims/${id}`),
    list: (who, query = '') => call(who, 'GET', `/expense-claims${query}`),
    edit: (who, id, body) => call(who, 'PATCH', `/expense-claims/${id}`, body),
    act: (who, id, action, body) => call(who, 'POST', `/expense-claims/${id}/${action}`, body),
    // A claim of `who`, created and moved along as far as `upTo` (draft, submitted, approved, paid).
    async claim(who, upTo = 'draft', body = { title: 'Client visit', lines: [line()] }) {
      const created = await call(who, 'POST', '/expense-claims', body);
      if (created.status !== 201) throw new Error(`create: ${created.status} ${created.text}`);
      const id = created.json.id;
      const steps = { submitted: [[who, 'submit']], approved: [[who, 'submit'], [PEOPLE.find((p) => p.id === who).managerId, 'approve']] };
      steps.paid = [...steps.approved, ['fin', 'pay']];
      for (const [actor, action] of steps[upTo] ?? []) {
        const res = await call(actor, 'POST', `/expense-claims/${id}/${action}`);
        if (res.status !== 200) throw new Error(`${action} by ${actor}: ${res.status} ${res.text}`);
      }
      return id;
    },
    async statusOf(id) {
      const res = await call('hana', 'GET', `/expense-claims/${id}`);
      if (res.status !== 200) throw new Error(`read ${id}: ${res.status}`);
      return res.json.status;
    },
  };
  const close = async () => {
    server.closeAllConnections?.();
    await new Promise((r) => server.close(r));
  };
  return { port, api, line, logs, clock: { set: (ms) => { current = ms; }, advance: (ms) => { current += ms; } }, close };
}

async function withApp(run, options) {
  const app = await startApp(options);
  try { await run(app); } finally { await app.close(); }
}

const is2xx = (r) => r.status >= 200 && r.status < 300;
const is4xx = (r) => r.status >= 400 && r.status < 500;
const pointers = (r) => (Array.isArray(r.json?.errors) ? r.json.errors.map((e) => e.pointer) : []);

module.exports = { withApp, startApp, request, NOW, TODAY, TYPE, PEOPLE, is2xx, is4xx, pointers };
