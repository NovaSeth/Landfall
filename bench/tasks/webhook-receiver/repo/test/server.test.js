'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { loadConfig } = require('../src/config.js');
const { createStore } = require('../src/store.js');
const { createServer } = require('../src/server.js');

const INVOICES = [
  { id: 'INV-2026-0001', customer: 'Kowalski i Wspólnicy sp.j.', amount: 12300, currency: 'PLN', status: 'open', paidAmount: 0 },
];

async function withServer(run, env = {}) {
  const server = createServer({ store: createStore(INVOICES), config: loadConfig(env) });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    await run(`http://127.0.0.1:${server.address().port}`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test('health', async () => {
  await withServer(async (base) => {
    const res = await fetch(`${base}/health`);
    assert.strictEqual(res.status, 200);
    assert.deepStrictEqual(await res.json(), { ok: true });
  });
});

test('returns one invoice', async () => {
  await withServer(async (base) => {
    const res = await fetch(`${base}/invoices/INV-2026-0001`);
    assert.strictEqual(res.status, 200);
    assert.deepStrictEqual(await res.json(), INVOICES[0]);
  });
});

test('404 for an unknown invoice', async () => {
  await withServer(async (base) => {
    assert.strictEqual((await fetch(`${base}/invoices/INV-2026-9999`)).status, 404);
  });
});

test('configuration defaults and PORT parsing', () => {
  const defaults = loadConfig({});
  assert.strictEqual(defaults.host, '127.0.0.1');
  assert.strictEqual(defaults.port, 3000);
  assert.strictEqual(loadConfig({ PORT: '8080' }).port, 8080);
  assert.throws(() => loadConfig({ PORT: 'eighty' }));
});

test('the store hands out copies', async () => {
  const store = createStore(INVOICES);
  const invoice = await store.getInvoice('INV-2026-0001');
  invoice.status = 'paid';
  assert.strictEqual((await store.getInvoice('INV-2026-0001')).status, 'open');
  await store.saveInvoice(invoice);
  assert.strictEqual((await store.getInvoice('INV-2026-0001')).status, 'paid');
});
