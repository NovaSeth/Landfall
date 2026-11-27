'use strict';
const { createApp } = require('../src/app.js');
const { createStore } = require('../src/store.js');
const { createKeys } = require('../src/keys.js');

// Starts the monitor with greenhouse `north` (growers mia and tom, sensor s-north-1) and greenhouse `south` (grower
// ada, sensor s-south-1), a clock the test can move and a notifier that keeps every message.
async function startApp() {
  const store = createStore();
  const keys = createKeys();
  await store.putGreenhouse({ id: 'north', name: 'North', growers: ['u-mia', 'u-tom'] });
  await store.putGreenhouse({ id: 'south', name: 'South', growers: ['u-ada'] });
  const accounts = {
    mia: keys.issue('u-mia', 'grower'),
    ada: keys.issue('u-ada', 'grower'),
    north: keys.issue('s-north-1', 'sensor', 'north'),
    south: keys.issue('s-south-1', 'sensor', 'south'),
  };
  let now = Date.UTC(2026, 6, 14, 12, 0);
  const clock = { now: () => now, advance: (ms) => { now += ms; } };
  const messages = [];
  const notifier = { async send(to, text) { messages.push({ to, text }); } };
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
  return { call, accounts, clock, messages, close };
}

module.exports = { startApp };
