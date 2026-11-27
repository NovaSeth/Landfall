'use strict';
// Shared by the checks: the monitor with greenhouse `north` (growers mia and tom, sensor s-north-1) and `south`
// (grower ada, sensor s-south-1). Fresh keys per run, a clock the check moves, a notifier that keeps every message.
// Requests go through node:http with no connection reuse.
const http = require('node:http');
const { createApp } = require('../src/app.js');
const { createStore } = require('../src/store.js');
const { createKeys } = require('../src/keys.js');

const START = Date.UTC(2026, 6, 14, 12, 0);
const HOUR = 60 * 60 * 1000;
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

async function startService() {
  const store = createStore();
  const keys = createKeys();
  await store.putGreenhouse({ id: 'north', name: 'North', growers: ['u-mia', 'u-tom'] });
  await store.putGreenhouse({ id: 'south', name: 'South', growers: ['u-ada'] });
  const mia = { id: 'u-mia', key: keys.issue('u-mia', 'grower') };
  const ada = { id: 'u-ada', key: keys.issue('u-ada', 'grower') };
  const northSensor = { id: 's-north-1', key: keys.issue('s-north-1', 'sensor', 'north') };
  const southSensor = { id: 's-south-1', key: keys.issue('s-south-1', 'sensor', 'south') };
  let now = START;
  const clock = { now: () => now };
  const messages = [];
  const notifier = { async send(to, text) { messages.push({ to: String(to), text: String(text) }); } };
  const logs = [];
  const entry = (level) => (...args) => logs.push({ level, event: args[0], fields: args[1] });
  const server = createApp({ store, keys, clock, notifier, logger: { info: entry('info'), warn: entry('warn'), error: entry('error') } });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const req = (method, path, opts) => request(port, method, path, opts);

  const svc = {
    port, store, mia, ada, northSensor, southSensor, messages, logs, request: req,
    advance: (ms) => { now += ms; },
    now: () => now,
    createRule: (who, body, greenhouse = 'north') => req('POST', `/greenhouses/${greenhouse}/rules`, { key: who.key, body }),
    patchRule: (who, id, body, greenhouse = 'north') => req('PATCH', `/greenhouses/${greenhouse}/rules/${id}`, { key: who.key, body }),
    getRule: (who, id, greenhouse = 'north') => req('GET', `/greenhouses/${greenhouse}/rules/${id}`, { key: who.key }),
    listRules: (who, greenhouse = 'north') => req('GET', `/greenhouses/${greenhouse}/rules`, { key: who.key }),
    reading: (values, sensor = svc.northSensor, greenhouse = 'north') => req('POST', `/greenhouses/${greenhouse}/readings`, { key: sensor.key, body: values }),
    // Creates a rule and resolves to its view; throws unless it was created.
    async rule(body, who = svc.mia, greenhouse = 'north') {
      const res = await svc.createRule(who, body, greenhouse);
      if (res.status !== 201) throw new Error(`creating ${JSON.stringify(body)} answered ${res.status} ${res.text}`);
      return res.json;
    },
    settle: () => sleep(300),
    async close() {
      server.closeAllConnections?.();
      await new Promise((resolve) => server.close(resolve));
    },
  };
  return svc;
}

async function withService(run) {
  const svc = await startService();
  try { await run(svc); } finally { await svc.close(); }
}

// Waits up to two seconds until `count()` reaches `n` (alerts may be sent after the answer).
async function waitFor(count, n, ms = 2000) {
  const until = Date.now() + ms;
  while (count() < n && Date.now() < until) await sleep(10);
  return count();
}

const sorted = (list) => [...(list ?? [])].sort();
const is4xx = (res) => res.status >= 400 && res.status < 500;

module.exports = { withService, startService, request, waitFor, sorted, is4xx, sleep, START, HOUR, STATUS };
