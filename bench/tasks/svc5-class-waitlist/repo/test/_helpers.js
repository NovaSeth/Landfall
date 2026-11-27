'use strict';
const { createApp } = require('../src/app.js');
const { createStore } = require('../src/store.js');
const { createKeys } = require('../src/keys.js');

const NOW = Date.UTC(2026, 8, 1, 7, 0);

// Starts the app with class c-spin-mon (2 places, instructor kim, tomorrow), members ann, bob and cy, and a notifier
// that keeps every e-mail.
async function startApp() {
  const store = createStore();
  const keys = createKeys();
  await store.putClass({ id: 'c-spin-mon', title: 'Spin', instructor: 'i-kim', startsAt: new Date(NOW + 24 * 3600 * 1000).toISOString(), capacity: 2 });
  const accounts = { kim: keys.issue('i-kim', 'instructor') };
  for (const name of ['ann', 'bob', 'cy']) {
    await store.putMember({ id: `m-${name}`, name: name.toUpperCase(), email: `${name}@example.test` });
    accounts[name] = keys.issue(`m-${name}`, 'member');
  }
  let now = NOW;
  const clock = { now: () => now, advance: (ms) => { now += ms; } };
  const mails = [];
  const notifier = { async send(to, subject, text) { mails.push({ to, subject, text }); } };
  const server = createApp({ store, keys, clock, notifier });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;

  async function call(method, path, { key, body } = {}) {
    const headers = {};
    if (key) headers.authorization = `Bearer ${key}`;
    if (body !== undefined) headers['content-type'] = 'application/json';
    const res = await fetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await res.text();
    return { status: res.status, json: text ? JSON.parse(text) : undefined };
  }
  const close = () => new Promise((resolve) => server.close(resolve));
  return { call, accounts, clock, mails, store, close };
}

module.exports = { startApp, NOW };
