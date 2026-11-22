'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createService } = require('../src/service.js');
const { createStore } = require('../src/store.js');
const { createApiKeys } = require('../src/api-keys.js');

async function withService(run) {
  const deps = {
    store: createStore(),
    apiKeys: createApiKeys(),
    clock: { now: () => Date.UTC(2026, 10, 2, 9, 30) },
    sendRequest: async () => ({ status: 200, headers: {}, body: Buffer.alloc(0) }),
    resolve: async () => ['93.184.216.34'],
  };
  const service = createService(deps);
  await new Promise((resolve) => service.server.listen(0, '127.0.0.1', resolve));
  try {
    await run(`http://127.0.0.1:${service.server.address().port}`, service, deps);
  } finally {
    await new Promise((resolve) => service.server.close(resolve));
  }
}

test('health', async () => {
  await withService(async (base) => {
    const res = await fetch(`${base}/health`);
    assert.strictEqual(res.status, 200);
    assert.deepStrictEqual(await res.json(), { ok: true });
  });
});

test('unknown routes answer 404 as JSON', async () => {
  await withService(async (base) => {
    const res = await fetch(`${base}/nothing/here`);
    assert.strictEqual(res.status, 404);
    assert.strictEqual(typeof (await res.json()).error, 'string');
  });
});
