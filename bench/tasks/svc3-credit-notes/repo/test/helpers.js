'use strict';
const { createApp } = require('../src/app.js');
const { createStore } = require('../src/store.js');
const { createApiKeys } = require('../src/api-keys.js');

const NOW = Date.UTC(2026, 10, 2, 9, 30);

// Starts the app on a free port with two organisations and runs `fn` with a small client.
async function withApp(fn, { store = createStore() } = {}) {
  const apiKeys = createApiKeys();
  const keys = {
    anna: apiKeys.issue({ userId: 'user-anna', orgId: 'org-a', role: 'accountant' }),
    vic: apiKeys.issue({ userId: 'user-vic', orgId: 'org-a', role: 'viewer' }),
    bob: apiKeys.issue({ userId: 'user-bob', orgId: 'org-b', role: 'accountant' }),
  };
  const events = [];
  let now = NOW;
  const clock = { now: () => now, advance: (ms) => { now += ms; } };
  const server = createApp({ store, apiKeys, clock, audit: { record: (e) => { events.push(e); } } });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, path, { key, body, headers = {} } = {}) => {
    const all = { ...headers };
    if (key) all.authorization = `Bearer ${key}`;
    if (body !== undefined) all['content-type'] = 'application/json';
    const res = await fetch(`${base}${path}`, { method, headers: all, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await res.text();
    let json;
    try { json = JSON.parse(text); } catch { json = undefined; }
    return { status: res.status, json };
  };
  const invoice = async (key, { currency = 'EUR', lines = [{ description: 'Work', quantity: 1, unitAmount: '100.00' }] } = {}) => {
    const customer = await call('POST', '/customers', { key, body: { name: 'Acme', email: 'billing@acme.example' } });
    const res = await call('POST', '/invoices', { key, body: { customerId: customer.json.id, currency, dueDate: '2026-12-01', lines } });
    if (res.status !== 201) throw new Error(`invoice: ${res.status} ${JSON.stringify(res.json)}`);
    return res.json;
  };
  try {
    await fn({ call, keys, events, clock, invoice });
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
}

module.exports = { withApp, NOW };
