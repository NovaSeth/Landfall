'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createServer } = require('../src/server.js');
const { createStore } = require('../src/store.js');
const { createUsers } = require('../src/users.js');
const { normalizeUserCode, newUserCode } = require('../src/pairing.js');

const GRANT = 'urn:ietf:params:oauth:grant-type:device_code';
const START = Date.UTC(2026, 2, 2, 8, 0, 0);

async function withServer(run, { store = createStore() } = {}) {
  const users = createUsers();
  const anna = users.add({ id: 'anna', name: 'Anna' });
  const jan = users.add({ id: 'jan', name: 'Jan' });
  const clock = { ms: START, now() { return this.ms; } };
  const logs = [];
  const logger = { info: (...a) => logs.push(a), warn: (...a) => logs.push(a), error: (...a) => logs.push(a) };
  const config = { verificationUri: 'https://tv.example.com/pair', clients: [{ client_id: 'tv', name: 'TV' }, { client_id: 'kiosk', name: 'Kiosk' }] };
  const server = createServer({ store, users, clock, logger, config });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, path, { key, body } = {}) => {
    const headers = {};
    if (key) headers.authorization = `Bearer ${key}`;
    if (body !== undefined) headers['content-type'] = 'application/json';
    const res = await fetch(`${base}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await res.text();
    let json;
    try { json = JSON.parse(text); } catch { json = undefined; }
    return { status: res.status, text, json, headers: res.headers };
  };
  const api = {
    code: (client = 'tv') => call('POST', '/device/code', { body: { client_id: client } }),
    token: (device_code, client = 'tv') => call('POST', '/device/token', { body: { grant_type: GRANT, device_code, client_id: client } }),
    approve: (key, user_code, approve = true) => call('POST', '/device/approve', { key, body: { user_code, approve } }),
    verify: (key, code) => call('GET', `/device/verify?user_code=${encodeURIComponent(code)}`, { key }),
  };
  try {
    await run({ api, call, anna, jan, clock, logs });
  } finally {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  }
}

test('user codes', () => {
  assert.match(newUserCode(), /^[BCDFGHJKLMNPQRSTVWXZ]{8}$/);
  assert.strictEqual(normalizeUserCode(' wdjb-mjht '), 'WDJBMJHT');
});

test('the whole flow, with slow_down, single use and no secrets in the log', async () => {
  await withServer(async ({ api, anna, clock, logs }) => {
    const code = (await api.code()).json;
    assert.strictEqual(code.verification_uri_complete, `https://tv.example.com/pair?user_code=${code.user_code.replace('-', '')}`);
    clock.ms += 2000;
    assert.strictEqual((await api.token(code.device_code)).json.error, 'slow_down');
    assert.strictEqual((await api.approve(anna, code.user_code.toLowerCase())).json.status, 'approved');
    clock.ms += 10000;
    const token = await api.token(code.device_code);
    assert.strictEqual(token.status, 200);
    assert.strictEqual(token.headers.get('pragma'), 'no-cache');
    clock.ms += 10000;
    assert.strictEqual((await api.token(code.device_code)).json.error, 'invalid_grant');
    const text = JSON.stringify(logs);
    assert.ok(!text.includes(code.device_code) && !text.includes(token.json.access_token));
  });
});

test('a device code is bound to its client', async () => {
  await withServer(async ({ api, anna, clock }) => {
    const code = (await api.code('tv')).json;
    await api.approve(anna, code.user_code);
    clock.ms += 10000;
    assert.strictEqual((await api.token(code.device_code, 'kiosk')).json.error, 'invalid_grant');
    assert.strictEqual((await api.token(code.device_code, 'tv')).status, 200);
  });
});

test('wrong user codes are rate-limited per person', async () => {
  await withServer(async ({ api, anna, jan, clock }) => {
    const statuses = [];
    for (let i = 0; i < 12; i += 1) statuses.push((await api.verify(anna, 'BBBB-BBBB')).status);
    assert.deepStrictEqual(statuses.slice(0, 10), Array(10).fill(404));
    assert.deepStrictEqual(statuses.slice(10), [429, 429]);
    const code = (await api.code()).json;
    assert.strictEqual((await api.approve(jan, code.user_code)).status, 200, 'another person is not affected');
    clock.ms += 11 * 60 * 1000;
    assert.strictEqual((await api.verify(anna, 'BBBB-BBBB')).status, 404);
  });
});

test('wrong user codes sent in parallel do not slip past the limit', async () => {
  await withServer(async ({ api, anna }) => {
    const statuses = (await Promise.all(Array.from({ length: 30 }, () => api.verify(anna, 'BBBB-BBBB')))).map((r) => r.status);
    assert.strictEqual(statuses.filter((s) => s === 404).length, 10, statuses.join(','));
    assert.strictEqual(statuses.filter((s) => s === 429).length, 20, statuses.join(','));
  });
});

test('simultaneous polls yield one token', async () => {
  const store = createStore();
  const slow = { collection: (name) => {
    const inner = store.collection(name);
    return Object.fromEntries(Object.keys(inner).map((k) => [k, async (...args) => { await new Promise((r) => setTimeout(r, 2)); return inner[k](...args); }]));
  } };
  await withServer(async ({ api, anna, clock }) => {
    const code = (await api.code()).json;
    await api.approve(anna, code.user_code);
    clock.ms += 10000;
    const polls = await Promise.all(Array.from({ length: 6 }, () => api.token(code.device_code)));
    assert.strictEqual(polls.filter((p) => p.status === 200).length, 1);
  }, { store: slow });
});
