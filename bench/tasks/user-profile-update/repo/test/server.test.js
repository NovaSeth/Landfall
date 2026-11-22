'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createServer } = require('../src/server.js');
const { createStore } = require('../src/store.js');
const { isEmail } = require('../src/users.js');

function seed() {
  return createStore({
    users: [
      { id: 'u-anna', tenantId: 't-acme', role: 'member', email: 'anna@acme.pl', displayName: 'Anna Nowak', locale: 'pl-PL', passwordHash: 'scrypt$anna', emailVerified: true },
      { id: 'u-olaf', tenantId: 't-globex', role: 'admin', email: 'olaf@globex.de', displayName: 'Olaf Berg', locale: 'de-DE', passwordHash: 'scrypt$olaf', emailVerified: true },
    ],
    sessions: { 'tok-anna': 'u-anna' },
    invoices: [
      { id: 'i-1', tenantId: 't-acme', number: 'FV/2026/001', total: 1230 },
      { id: 'i-2', tenantId: 't-globex', number: 'RE-2026-17', total: 990 },
    ],
  });
}

async function withServer(run) {
  const server = createServer({ store: seed() });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const get = (path, token) => fetch(`${base}${path}`, { headers: token ? { authorization: `Bearer ${token}` } : {} });
  try {
    await run(get);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test('health needs no session', async () => {
  await withServer(async (get) => {
    const res = await get('/health');
    assert.strictEqual(res.status, 200);
    assert.deepStrictEqual(await res.json(), { ok: true });
  });
});

test('401 without a valid session', async () => {
  await withServer(async (get) => {
    assert.strictEqual((await get('/invoices')).status, 401);
    assert.strictEqual((await get('/invoices', 'tok-unknown')).status, 401);
  });
});

test('invoices are scoped to the caller tenant', async () => {
  await withServer(async (get) => {
    const body = await (await get('/invoices', 'tok-anna')).json();
    assert.deepStrictEqual(body.invoices.map((i) => i.id), ['i-1']);
  });
});

test('GET /users/:id returns the public view', async () => {
  await withServer(async (get) => {
    const res = await get('/users/u-anna', 'tok-anna');
    assert.strictEqual(res.status, 200);
    const user = await res.json();
    assert.strictEqual(user.displayName, 'Anna Nowak');
    assert.strictEqual(user.passwordHash, undefined);
  });
});

test('users of another tenant and unknown users are 404', async () => {
  await withServer(async (get) => {
    assert.strictEqual((await get('/users/u-olaf', 'tok-anna')).status, 404);
    assert.strictEqual((await get('/users/u-nobody', 'tok-anna')).status, 404);
  });
});

test('isEmail', () => {
  assert.ok(isEmail('anna.nowak@acme.pl'));
  for (const bad of ['', 'anna', 'anna@', '@acme.pl', 'anna nowak@acme.pl', 42, null]) assert.ok(!isEmail(bad), String(bad));
});
