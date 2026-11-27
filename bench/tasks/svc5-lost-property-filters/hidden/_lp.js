'use strict';
// Shared by the hidden checks: a register with many items at KGX (more than one page of 100), a few at LDS, and
// items at YRK whose descriptions carry a random marker; three users: kim (staff at KGX), lee (staff at KGX and LDS)
// and sue (supervisor). Today is 2026-11-02.
const crypto = require('node:crypto');
const { createServer } = require('../src/server.js');
const { createStore } = require('../src/store.js');
const { createStaff } = require('../src/staff.js');

const NOW = Date.UTC(2026, 10, 2, 10, 0);
const CATEGORIES = ['bags', 'umbrellas', 'phones', 'keys', 'clothing', 'documents', 'other'];
const LONG_PHRASE = 'navy blue wool overcoat with brass buttons and a folded timetable in the left pocket, left on the 07:12 to Edinburgh near coach C';

function dateDaysAgo(days) {
  return new Date(NOW - days * 86400000).toISOString().slice(0, 10);
}

function seed(secret) {
  const items = [];
  const add = (category, description, station, daysAgo, status = 'held') => {
    items.push({ id: `LP-${String(items.length + 1).padStart(6, '0')}`, category, description, station, foundAt: dateDaysAgo(daysAgo), status });
  };
  for (let i = 0; i < 120; i += 1) add(CATEGORIES[i % CATEGORIES.length], `KGX found item ${i}`, 'KGX', i % 60);
  for (let i = 0; i < 5; i += 1) add('bags', `KGX claimed bag ${i}`, 'KGX', 10 + i, 'claimed');
  add('bags', 'KGX old holdall', 'KGX', 200);
  add('umbrellas', 'KGX old golf umbrella', 'KGX', 150);
  add('phones', 'KGX old phone', 'KGX', 120);
  add('clothing', `KGX ${LONG_PHRASE}`, 'KGX', 3);
  add('bags', 'LDS tote bag', 'LDS', 4);
  add('bags', 'LDS laptop bag', 'LDS', 6);
  add('umbrellas', 'LDS umbrella', 'LDS', 5);
  add('umbrellas', 'LDS child umbrella', 'LDS', 8);
  add('keys', 'LDS keys', 'LDS', 2);
  add('keys', 'LDS car key', 'LDS', 9);
  add('bags', 'LDS old suitcase', 'LDS', 300);
  add('bags', `YRK bag ${secret}`, 'YRK', 1);
  add('umbrellas', `YRK umbrella ${secret}`, 'YRK', 2);
  add('phones', `YRK phone ${secret}`, 'YRK', 3);
  add('keys', `YRK keys ${secret}`, 'YRK', 4);
  add('documents', `YRK passport ${secret}`, 'YRK', 5);
  add('bags', `YRK old bag ${secret}`, 'YRK', 250);
  add('umbrellas', `YRK old umbrella ${secret}`, 'YRK', 200);
  return items;
}

async function startService() {
  const secret = `YRK-${crypto.randomBytes(6).toString('hex')}`;
  const items = seed(secret);
  const store = createStore(items);
  const staff = createStaff();
  const kim = staff.issue({ id: 'kim', role: 'staff', stations: ['KGX'] });
  const lee = staff.issue({ id: 'lee', role: 'staff', stations: ['KGX', 'LDS'] });
  const sue = staff.issue({ id: 'sue', role: 'supervisor' });
  const server = createServer({ store, staff, clock: { now: () => NOW } });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;

  async function call(method, path, token, body) {
    const headers = {};
    if (token) headers.authorization = `Bearer ${token}`;
    if (body !== undefined) headers['content-type'] = 'application/json';
    const res = await fetch(`${base}${path}`, { method, headers, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body) });
    const text = await res.text();
    let json;
    try { json = JSON.parse(text); } catch { json = undefined; }
    return { status: res.status, headers: Object.fromEntries(res.headers), text, json };
  }
  const get = (path, token) => call('GET', path, token);

  // What the register holds, independent of the API.
  const truth = {
    items,
    // The ids that match, in the specified order, computed from the seed.
    ids(filter) {
      return items
        .filter((i) => (!filter.categories || filter.categories.includes(i.category))
          && (filter.statuses ?? ['held']).includes(i.status)
          && (!filter.stations || filter.stations.includes(i.station))
          && (!filter.q || i.description.toLowerCase().includes(filter.q.toLowerCase())))
        .sort((a, b) => (a.foundAt !== b.foundAt ? (a.foundAt < b.foundAt ? 1 : -1) : a.id < b.id ? 1 : -1))
        .map((i) => i.id);
    },
  };

  const close = async () => {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  };
  return { base, secret, store, kim, lee, sue, call, get, truth, close };
}

async function withService(run) {
  const service = await startService();
  try {
    await run(service);
  } finally {
    await service.close();
  }
}

// RFC 4180 rows of a CSV text.
function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { field += '"'; i += 1; } else if (ch === '"') quoted = false; else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { row.push(field); field = ''; } else if (ch === '\r' && text[i + 1] === '\n') { row.push(field); rows.push(row); row = []; field = ''; i += 1; } else field += ch;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return rows;
}

const is4xx = (res) => res.status >= 400 && res.status < 500;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// A service may answer first and update the store afterwards. waitFor polls `condition` (async) until it holds or two
// seconds have passed, and returns whether it held.
async function waitFor(condition, maxMs = 2000) {
  const end = Date.now() + maxMs;
  for (;;) {
    if (await condition()) return true;
    if (Date.now() >= end) return false;
    await sleep(25);
  }
}

// Lets pending work finish before a check asserts that something did not happen: waits until the statuses in the
// store have not changed for `quietMs`, at most two seconds.
async function settle(store, quietMs = 300, maxMs = 2000) {
  const snapshot = async () => JSON.stringify((await store.all()).map((i) => [i.id, i.status]).sort());
  const end = Date.now() + maxMs;
  let last = await snapshot();
  let since = Date.now();
  while (Date.now() < end) {
    await sleep(25);
    const now = await snapshot();
    if (now !== last) { last = now; since = Date.now(); } else if (Date.now() - since >= quietMs) return;
  }
}

module.exports = { withService, startService, parseCsv, is4xx, waitFor, settle, NOW, LONG_PHRASE, dateDaysAgo };
