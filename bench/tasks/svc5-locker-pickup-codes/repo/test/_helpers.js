'use strict';
const { createApp } = require('../src/app.js');
const { createStore } = require('../src/store.js');
const { createKeys } = require('../src/keys.js');

// Starts the app with a resident, a courier and the kiosk, a clock the test can move and a notifier that keeps
// every message. Resolves to helpers for requests; call close() at the end.
async function startApp() {
  const keys = createKeys();
  const accounts = {
    ana: keys.issue('r-ana', 'resident'),
    ben: keys.issue('r-ben', 'resident'),
    courier: keys.issue('c-swift', 'courier'),
    kiosk: keys.issue('k-lobby', 'kiosk'),
  };
  let now = Date.UTC(2026, 2, 9, 8, 0);
  const clock = { now: () => now, advance: (ms) => { now += ms; } };
  const messages = [];
  const notifier = { async send(to, text) { messages.push({ to, text }); } };
  const logs = [];
  const logger = Object.fromEntries(['info', 'warn', 'error'].map((level) => [level, (event, fields) => logs.push({ level, event, fields })]));
  const server = createApp({ store: createStore(), keys, clock, notifier, logger });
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
  const lastCode = (to) => /Pickup code: (\d{6})/.exec(messages.filter((m) => m.to === to).at(-1).text)[1];
  const close = () => new Promise((resolve) => server.close(resolve));
  return { call, accounts, clock, messages, logs, lastCode, close };
}

module.exports = { startApp };
