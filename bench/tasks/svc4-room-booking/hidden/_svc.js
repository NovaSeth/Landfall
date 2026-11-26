'use strict';
// Shared by the checks: the service with three users (anna, jan, and olga who is an admin), three rooms whose ids
// sort differently as strings and as numbers (r1, r2, r10), a frozen clock, and raw HTTP through node:http.
const http = require('node:http');
const { createServer } = require('../src/server.js');
const { createStore } = require('../src/store.js');
const { createUsers } = require('../src/users.js');

const NOW = Date.UTC(2026, 2, 2, 8, 0); // Monday 2026-03-02 08:00 office time
const ROOMS = [
  { id: 'r1', name: 'Fjord' },
  { id: 'r2', name: 'Glacier' },
  { id: 'r10', name: 'Summit' },
];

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

// options.wrapStore(store) may replace the store (a slower one, a failing one).
async function startService(options = {}) {
  const users = createUsers();
  const anna = { id: 'user-anna', key: users.add({ id: 'user-anna', name: 'Anna Berg', admin: false }) };
  const jan = { id: 'user-jan', key: users.add({ id: 'user-jan', name: 'Jan Novak', admin: false }) };
  const olga = { id: 'user-olga', key: users.add({ id: 'user-olga', name: 'Olga Admin', admin: true }) };
  const base = createStore();
  const store = options.wrapStore ? options.wrapStore(base) : base;
  const logs = [];
  const record = (level) => (...args) => logs.push([level, ...args]);
  const server = createServer({
    store,
    users,
    rooms: ROOMS.map((r) => ({ ...r })),
    clock: { now: () => NOW },
    logger: { info: record('info'), warn: record('warn'), error: record('error') },
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const req = (method, path, opts) => request(port, method, path, opts);
  const api = {
    book: (key, body) => req('POST', '/bookings', { key, body }),
    day: (key, date) => req('GET', `/bookings?date=${encodeURIComponent(date)}`, { key }),
    get: (key, id) => req('GET', `/bookings/${id}`, { key }),
    cancel: (key, id) => req('DELETE', `/bookings/${id}`, { key }),
    feed: (roomId) => req('GET', `/rooms/${encodeURIComponent(roomId)}/calendar.ics`),
  };
  const close = async () => {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  };
  return { port, anna, jan, olga, logs, request: req, api, close };
}

async function withService(run, options) {
  const service = await startService(options);
  try {
    await run(service);
  } finally {
    await service.close();
  }
}

// An iCalendar text as a list of content lines: unfolded (RFC 5545 3.1), split on CRLF, and also on a bare LF or CR,
// since a calendar app treats those as line ends too.
function icsLines(text) {
  return String(text).replace(/\r\n[ \t]/g, '').split(/\r\n|\n|\r/).filter((line) => line.length > 0);
}

// The VEVENTs of a feed, each as { NAME: value } of its properties (parameters dropped).
function icsEvents(text) {
  const events = [];
  let current = null;
  for (const line of icsLines(text)) {
    if (line === 'BEGIN:VEVENT') { current = {}; continue; }
    if (line === 'END:VEVENT') { if (current) events.push(current); current = null; continue; }
    if (!current) continue;
    const colon = line.indexOf(':');
    if (colon < 0) continue;
    const name = line.slice(0, colon).split(';', 1)[0].toUpperCase();
    if (!(name in current)) current[name] = line.slice(colon + 1);
  }
  return events;
}

// The RFC 5545 TEXT unescaping a calendar app does.
function icsUnescape(value) {
  return String(value).replace(/\\([\\;,nN])/g, (_, c) => (c === 'n' || c === 'N' ? '\n' : c));
}

const is2xx = (res) => res.status >= 200 && res.status < 300;
const is4xx = (res) => res.status >= 400 && res.status < 500;
const settle = () => new Promise((resolve) => setTimeout(resolve, 50));

module.exports = { withService, startService, request, NOW, ROOMS, icsLines, icsEvents, icsUnescape, is2xx, is4xx, settle };
