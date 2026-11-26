'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createServer } = require('../src/server.js');
const { createStore } = require('../src/store.js');
const { createApiKeys } = require('../src/api-keys.js');

async function withServer(run) {
  const apiKeys = createApiKeys();
  const key = apiKeys.issue('acct_1');
  const server = createServer({ store: createStore(), apiKeys, clock: { now: () => Date.UTC(2026, 10, 2, 9, 30) } });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = (method, path, body) => fetch(`${base}${path}`, {
    method,
    headers: { authorization: `Bearer ${key}`, ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  try {
    await run(call, base);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test('create, search and export contacts', async () => {
  await withServer(async (call) => {
    const created = await call('POST', '/contacts', { name: 'Anna Smith', company: 'Acme', email: 'anna@acme.example' });
    assert.strictEqual(created.status, 201);
    await call('POST', '/contacts', { name: 'Jan Nowak', company: 'Nowak, Sons', email: 'jan@nowak.example' });
    assert.strictEqual((await call('POST', '/contacts', { name: 'Anna Smith', company: 'Acme' })).status, 409);

    const found = await (await call('GET', '/contacts?q=smith')).json();
    assert.deepStrictEqual(found.contacts.map((c) => c.name), ['Anna Smith']);
    const byCompany = await (await call('GET', '/contacts?company=Acme')).json();
    assert.strictEqual(byCompany.contacts.length, 1);
    const suggestions = await (await call('GET', '/companies?prefix=no')).json();
    assert.deepStrictEqual(suggestions.companies, ['Nowak, Sons']);

    const csv = await (await call('GET', '/export.csv')).text();
    assert.strictEqual(csv, 'name,company,email\r\nAnna Smith,Acme,anna@acme.example\r\nJan Nowak,"Nowak, Sons",jan@nowak.example\r\n');
  });
});

test('requests need a key', async () => {
  await withServer(async (call, base) => {
    assert.strictEqual((await fetch(`${base}/contacts`)).status, 401);
    assert.strictEqual((await fetch(`${base}/health`)).status, 200);
  });
});
