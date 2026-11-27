'use strict';
const { createApp } = require('../src/app.js');
const { createStore } = require('../src/store.js');
const { createKeys } = require('../src/keys.js');

// Starts the wiki with a `handbook` space (olga owner, erik editor, vera viewer) and an archived `old-intranet`
// space where erik is an editor. Resolves to request helpers; call close() at the end.
async function startApp() {
  const store = createStore();
  const keys = createKeys();
  const users = Object.fromEntries(['olga', 'erik', 'vera', 'nils'].map((name) => [name, keys.issue(`u-${name}`)]));
  await store.putSpace({ id: 'handbook', name: 'Handbook', members: { 'u-olga': 'owner', 'u-erik': 'editor', 'u-vera': 'viewer' } });
  await store.putSpace({ id: 'old-intranet', name: 'Old intranet', archived: true, members: { 'u-erik': 'editor' } });
  let now = Date.UTC(2026, 4, 4, 9, 0);
  const clock = { now: () => now, advance: (ms) => { now += ms; } };
  const logs = [];
  const logger = Object.fromEntries(['info', 'warn', 'error'].map((level) => [level, (event, fields) => logs.push({ level, event, fields })]));
  const server = createApp({ store, keys, clock, logger });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;

  async function call(method, path, { key, body, headers = {} } = {}) {
    const all = { ...headers };
    if (key) all.authorization = `Bearer ${key}`;
    if (body !== undefined) all['content-type'] = 'application/json';
    const res = await fetch(base + path, { method, headers: all, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await res.text();
    return { status: res.status, etag: res.headers.get('etag'), json: text ? JSON.parse(text) : undefined };
  }
  const close = () => new Promise((resolve) => server.close(resolve));
  return { call, users, store, clock, logs, close };
}

module.exports = { startApp };
