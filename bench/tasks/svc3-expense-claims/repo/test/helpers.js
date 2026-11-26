'use strict';
const { createApp } = require('../src/app.js');
const { createStore } = require('../src/store.js');
const { createDirectory } = require('../src/directory.js');
const { createTokens } = require('../src/tokens.js');

// 2026-11-02 09:30 UTC, 10:30 in Warsaw.
const NOW = Date.UTC(2026, 10, 2, 9, 30);

// A small company: dana manages mark, mark manages eva and eli, hana is hr, fin is finance.
const PEOPLE = [
  { id: 'dana', name: 'Dana', managerId: null },
  { id: 'mark', name: 'Mark', managerId: 'dana' },
  { id: 'eva', name: 'Eva', managerId: 'mark' },
  { id: 'eli', name: 'Eli', managerId: 'mark' },
  { id: 'hana', name: 'Hana', managerId: 'dana', roles: ['hr'] },
  { id: 'fin', name: 'Finn', managerId: 'dana', roles: ['finance'] },
];

async function withApp(fn, { store = createStore(), timeZone = 'Europe/Warsaw' } = {}) {
  const directory = createDirectory(PEOPLE);
  const tokens = createTokens();
  const as = Object.fromEntries(PEOPLE.map((p) => [p.id, tokens.issue(p.id)]));
  let now = NOW;
  const clock = { now: () => now, set: (ms) => { now = ms; } };
  const server = createApp({ store, directory, tokens, clock, config: { timeZone } });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, path, who, body) => {
    const headers = who ? { authorization: `Bearer ${as[who]}` } : {};
    if (body !== undefined) headers['content-type'] = 'application/json';
    const res = await fetch(`${base}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await res.text();
    return { status: res.status, type: res.headers.get('content-type'), json: text ? JSON.parse(text) : undefined };
  };
  try {
    await fn({ call, clock });
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
}

module.exports = { withApp, NOW, PEOPLE };
