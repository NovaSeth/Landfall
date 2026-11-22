'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createServer } = require('../src/server.js');
const { createStore } = require('../src/store.js');

const invoices = [
  { tenantId: 'acme', number: 'FV/2026/001', customer: 'Jan Kowalski', issueDate: '2026-03-02', net: 100000, vat: 23000, gross: 123000 },
  { tenantId: 'acme', number: 'FV/2026/002', customer: 'Anna Nowak', issueDate: '2026-03-05', net: 5000, vat: 1150, gross: 6150 },
  { tenantId: 'globex', number: 'GX/7', customer: 'Zbigniew Wiśniewski', issueDate: '2026-03-04', net: 777, vat: 0, gross: 777 },
];

async function withServer(run) {
  const server = createServer({ store: createStore(invoices), apiKeys: { 'key-acme': 'acme', 'key-globex': 'globex' } });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    await run((path, key) => fetch(`${base}${path}`, { headers: key ? { 'x-api-key': key } : {} }));
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test('health needs no key', async () => {
  await withServer(async (get) => {
    const res = await get('/health');
    assert.strictEqual(res.status, 200);
    assert.deepStrictEqual(await res.json(), { ok: true });
  });
});

test("lists only the caller's invoices", async () => {
  await withServer(async (get) => {
    const res = await get('/invoices', 'key-acme');
    assert.strictEqual(res.status, 200);
    const { invoices: listed } = await res.json();
    assert.deepStrictEqual(listed.map((invoice) => invoice.number), ['FV/2026/001', 'FV/2026/002']);
  });
});

test('401 without a known API key', async () => {
  await withServer(async (get) => {
    assert.strictEqual((await get('/invoices')).status, 401);
    assert.strictEqual((await get('/invoices', 'key-unknown')).status, 401);
  });
});

test('404 for an unknown route', async () => {
  await withServer(async (get) => {
    assert.strictEqual((await get('/nope', 'key-acme')).status, 404);
  });
});
