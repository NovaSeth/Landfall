'use strict';
// Shared by the checks: the service with an org chart (ana and ben report to mark, cara to nina; mark, nina and olga
// report to boss; olga works in HR), a frozen clock on Friday 2026-03-06 16:00, and raw HTTP through node:http.
const http = require('node:http');
const { createServer } = require('../src/server.js');
const { createStore } = require('../src/store.js');
const { createUsers } = require('../src/users.js');
const { createOrg } = require('../src/org.js');

const NOW = Date.UTC(2026, 2, 6, 16, 0, 0);
const WEEK = '2026-03-02';
const NEXT = '2026-03-09';
const day = (offset, week = WEEK) => new Date(Date.parse(`${week}T00:00:00Z`) + offset * 86400000).toISOString().slice(0, 10);

function request(port, method, path, { body, key, headers = {}, timeoutMs = 5000 } = {}) {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? null : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
    const all = { ...headers };
    if (key !== undefined) all.authorization = `Bearer ${key}`;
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

async function startService(options = {}) {
  const users = createUsers();
  const people = {};
  for (const [name, admin] of [['ana', false], ['ben', false], ['cara', false], ['mark', false], ['nina', false], ['olga', true], ['boss', false]]) {
    const id = `user-${name}`;
    people[name] = { id, key: users.add({ id, name, admin }) };
  }
  const org = createOrg({
    'user-ana': 'user-mark',
    'user-ben': 'user-mark',
    'user-cara': 'user-nina',
    'user-mark': 'user-boss',
    'user-nina': 'user-boss',
    'user-olga': 'user-boss',
    'user-boss': null,
  });
  const base = createStore();
  const store = options.wrapStore ? options.wrapStore(base) : base;
  const clock = { ms: NOW, now() { return this.ms; } };
  const logs = [];
  const record = (level) => (...args) => logs.push([level, ...args]);
  const server = createServer({ store, users, org, clock, logger: { info: record('info'), warn: record('warn'), error: record('error') } });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const req = (method, path, opts) => request(port, method, path, opts);
  const enc = encodeURIComponent;
  const api = {
    sheet: (who, week = WEEK) => req('GET', `/timesheets/${enc(week)}`, { key: who.key }),
    add: (who, entry, week = WEEK) => req('POST', `/timesheets/${enc(week)}/entries`, { key: who.key, body: entry }),
    remove: (who, id, week = WEEK) => req('DELETE', `/timesheets/${enc(week)}/entries/${enc(String(id))}`, { key: who.key }),
    submit: (who, body, week = WEEK) => req('POST', `/timesheets/${enc(week)}/submit`, { key: who.key, body }),
    approvals: (who) => req('GET', '/approvals', { key: who.key }),
    team: (who, employee, week = WEEK) => req('GET', `/team/${enc(employee)}/timesheets/${enc(week)}`, { key: who.key }),
    approve: (who, employee, week = WEEK) => req('POST', `/team/${enc(employee)}/timesheets/${enc(week)}/approve`, { key: who.key }),
    giveBack: (who, employee, reason, week = WEEK) => req('POST', `/team/${enc(employee)}/timesheets/${enc(week)}/return`, { key: who.key, body: reason === undefined ? undefined : { reason } }),
  };
  // A sheet with one entry per given [dayOffset, hours], then submitted.
  api.fileWeek = async (who, hours = [[0, 8]], week = WEEK) => {
    for (const [offset, h] of hours) {
      const res = await api.add(who, { day: day(offset, week), hours: h, project: 'Website relaunch' }, week);
      if (res.status !== 201) throw new Error(`add: ${res.status} ${res.text}`);
    }
    const sub = await api.submit(who, undefined, week);
    if (sub.status !== 200) throw new Error(`submit: ${sub.status} ${sub.text}`);
    return sub.json;
  };
  const close = async () => {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  };
  return { port, ...people, people, org, clock, logs, request: req, api, close };
}

async function withService(run, options) {
  const service = await startService(options);
  try {
    await run(service);
  } finally {
    await service.close();
  }
}

const slowStore = (store) => ({
  collection(name) {
    const inner = store.collection(name);
    const wrapped = {};
    for (const method of Object.keys(inner)) {
      wrapped[method] = async (...args) => {
        await new Promise((resolve) => setTimeout(resolve, 2 + Math.floor(Math.random() * 6)));
        return inner[method](...args);
      };
    }
    return wrapped;
  },
});

const is2xx = (res) => res.status >= 200 && res.status < 300;
const is4xx = (res) => res.status >= 400 && res.status < 500;

module.exports = { withService, startService, request, slowStore, NOW, WEEK, NEXT, day, is2xx, is4xx };
