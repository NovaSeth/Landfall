'use strict';
// Shared by the checks: the service with three residents, two officers and an admin (fresh random tokens per run), a
// clock frozen on a Wednesday, and raw HTTP through node:http. options.wrapStore(store) may replace the store.
const http = require('node:http');
const { createServer } = require('../src/server.js');
const { createStore } = require('../src/store.js');
const { createAccounts } = require('../src/accounts.js');

const NOW = Date.UTC(2026, 10, 4, 9, 30); // Wednesday 2026-11-04
const TODAY = '2026-11-04';
const day = (offset) => new Date(Date.UTC(2026, 10, 4 + offset)).toISOString().slice(0, 10);

const PEOPLE = {
  ewa: { id: 'res-ewa', role: 'resident', name: 'Ewa Zielińska', flat: '12', phone: '+48 601 234 567' },
  piotr: { id: 'res-piotr', role: 'resident', name: 'Piotr Nowicki', flat: '7B', phone: '+48 602 765 432' },
  ola: { id: 'res-ola', role: 'resident', name: 'Ola Wrona', flat: '3', phone: '+48 603 111 999' },
  officer: { id: 'off-kasia', role: 'officer', name: 'Kasia Officer', flat: '', phone: '+48 604 000 111' },
  admin: { id: 'adm-marek', role: 'admin', name: 'Marek Admin', flat: '', phone: '+48 605 222 333' },
};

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

async function startService(options = {}) {
  const accounts = createAccounts();
  const tokens = {};
  for (const [name, account] of Object.entries(PEOPLE)) tokens[name] = accounts.add(account);
  const store = options.wrapStore ? options.wrapStore(createStore()) : createStore();
  const logs = [];
  const record = (level) => (...args) => logs.push([level, ...args]);
  const server = createServer({ store, accounts, clock: { now: () => NOW }, logger: { info: record('info'), warn: record('warn'), error: record('error') } });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const call = (who, method, path, body, opts = {}) => request(port, method, path, { token: who ? tokens[who] : undefined, body, ...opts });
  const q = encodeURIComponent;
  const api = {
    register: (who, plate, date = TODAY) => call(who, 'POST', '/permits', { plate, date }),
    permits: (who) => call(who, 'GET', '/permits'),
    cancel: (who, plate, date = TODAY) => call(who, 'DELETE', `/permits?plate=${q(plate)}&date=${q(date)}`),
    check: (plate, who = 'officer') => call(who, 'GET', `/check?plate=${q(plate)}`),
    ban: (plate, reason = 'Blocked the fire lane twice', who = 'admin') => call(who, 'POST', '/bans', { plate, reason }),
    bans: (who = 'admin') => call(who, 'GET', '/bans'),
    unban: (plate, who = 'admin') => call(who, 'DELETE', `/bans/${q(plate)}`),
  };
  const close = async () => {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  };
  return { port, tokens, call, api, logs, close };
}

async function withService(run, options) {
  const service = await startService(options);
  try {
    await run(service);
  } finally {
    await service.close();
  }
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 50));
const is4xx = (res) => res.status >= 400 && res.status < 500;

module.exports = { withService, startService, request, NOW, TODAY, day, PEOPLE, settle, is4xx };
