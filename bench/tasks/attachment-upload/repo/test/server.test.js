'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createServer } = require('../src/server.js');
const { createStore } = require('../src/store.js');

async function withServer(run) {
  const uploadsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'invoicing-'));
  const store = createStore({
    apiKeys: { 'key-acme': 'acme', 'key-globex': 'globex' },
    invoices: [
      { id: 'FV-2026-002', tenantId: 'acme', number: 'FV/2026/002', total: 4100 },
      { id: 'FV-2026-001', tenantId: 'acme', number: 'FV/2026/001', total: 12300 },
      { id: 'GX-2026-001', tenantId: 'globex', number: 'GX/2026/001', total: 999 },
    ],
  });
  const server = createServer({ store, uploadsDir });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const get = (route, key) => fetch(`${base}${route}`, { headers: key ? { 'x-api-key': key } : {} });
  try {
    await run(get);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(uploadsDir, { recursive: true, force: true });
  }
}

test('health needs no key', async () => {
  await withServer(async (get) => {
    const res = await get('/health');
    assert.strictEqual(res.status, 200);
    assert.deepStrictEqual(await res.json(), { ok: true });
  });
});

test('401 without a known API key', async () => {
  await withServer(async (get) => {
    assert.strictEqual((await get('/invoices')).status, 401);
    assert.strictEqual((await get('/invoices', 'key-nobody')).status, 401);
  });
});

test("lists only the caller's invoices, sorted by id", async () => {
  await withServer(async (get) => {
    const { invoices } = await (await get('/invoices', 'key-acme')).json();
    assert.deepStrictEqual(invoices.map((invoice) => invoice.id), ['FV-2026-001', 'FV-2026-002']);
  });
});

test('reads one invoice of the caller', async () => {
  await withServer(async (get) => {
    const res = await get('/invoices/FV-2026-001', 'key-acme');
    assert.strictEqual(res.status, 200);
    assert.strictEqual((await res.json()).total, 12300);
  });
});

test("another tenant's invoice looks like a missing one", async () => {
  await withServer(async (get) => {
    assert.strictEqual((await get('/invoices/GX-2026-001', 'key-acme')).status, 404);
    assert.strictEqual((await get('/invoices/FV-2026-999', 'key-acme')).status, 404);
  });
});
