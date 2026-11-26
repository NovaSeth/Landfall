'use strict';
const { createApp } = require('../src/app.js');
const { createStore } = require('../src/store.js');
const { createUsers } = require('../src/users.js');
const { createSessions } = require('../src/sessions.js');

const NOW = Date.UTC(2026, 10, 2, 9, 30);
const PEOPLE = [
  { id: 'u-olivia', email: 'olivia@example.com', name: 'Olivia' },
  { id: 'u-adam', email: 'adam@example.com', name: 'Adam' },
  { id: 'u-mia', email: 'mia@example.com', name: 'Mia' },
  { id: 'u-ivy', email: 'ivy@example.com', name: 'Ivy' },
];

async function withApp(fn) {
  const users = createUsers(PEOPLE);
  const sessions = createSessions();
  const as = Object.fromEntries(PEOPLE.map((p) => [p.id.slice(2), sessions.issue(p.id)]));
  const mails = [];
  const logs = [];
  let now = NOW;
  const server = createApp({
    store: createStore(), users, sessions,
    mailer: { send: async (m) => { mails.push(m); } },
    clock: { now: () => now },
    logger: { info: (e, f) => logs.push([e, f]), warn() {}, error() {} },
    config: { publicUrl: 'https://app.teamspace.example' },
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (who, method, path, body) => {
    const headers = who ? { authorization: `Bearer ${as[who] ?? who}` } : {};
    if (body !== undefined) headers['content-type'] = 'application/json';
    const res = await fetch(`${base}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await res.text();
    return { status: res.status, json: text ? JSON.parse(text) : undefined };
  };
  try {
    await fn({ call, mails, logs, clock: { set: (ms) => { now = ms; } } });
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
}

module.exports = { withApp, NOW };
