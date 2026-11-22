'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createServer } = require('../src/server.js');
const { createMemoryStore } = require('../src/store.js');
const { createTenants } = require('../src/tenants.js');

async function withServer(run) {
  const store = createMemoryStore();
  const tenants = createTenants([{ id: 't-acme', name: 'Acme sp. z o.o.', apiKey: 'acme-key' }]);
  const server = createServer({ store, tenants, clock: { now: () => Date.UTC(2026, 10, 30, 12) }, config: { webhookSecret: 'test-secret' } });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    await run(`http://127.0.0.1:${server.address().port}`);
  } finally {
    server.closeAllConnections();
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

test('the memory store keeps copies and applies updates of one key in order', async () => {
  const store = createMemoryStore();
  const value = { n: 1 };
  await store.set('a', value);
  value.n = 2;
  assert.deepStrictEqual(await store.get('a'), { n: 1 });
  const results = await Promise.all(Array.from({ length: 20 }, () => store.update('counter', (n) => (n ?? 0) + 1)));
  assert.deepStrictEqual(results.sort((x, y) => x - y), Array.from({ length: 20 }, (_, i) => i + 1));
  assert.deepStrictEqual(await store.list('co'), ['counter']);
  assert.deepStrictEqual(await store.getMany(['a', 'missing']), [{ n: 1 }, undefined]);
});

test('tenants are found by API key', () => {
  const tenants = createTenants([{ id: 't-acme', name: 'Acme sp. z o.o.', apiKey: 'acme-key' }]);
  assert.deepStrictEqual(tenants.authenticate('acme-key'), { id: 't-acme', name: 'Acme sp. z o.o.' });
  assert.strictEqual(tenants.authenticate('other'), null);
  assert.strictEqual(tenants.authenticate(undefined), null);
});
