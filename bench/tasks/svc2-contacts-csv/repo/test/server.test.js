'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createServer } = require('../src/server.js');
const { createStore } = require('../src/store.js');
const { createApiKeys } = require('../src/api-keys.js');

async function withServer(run) {
  let n = 0;
  const deps = {
    store: createStore(),
    apiKeys: createApiKeys(),
    clock: { now: () => Date.UTC(2026, 10, 20, 8, 0) },
    ids: () => `id-${(n += 1)}`,
  };
  const server = createServer(deps);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    await run(`http://127.0.0.1:${server.address().port}`, deps);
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

test('unknown routes answer 404 as JSON', async () => {
  await withServer(async (base) => {
    const res = await fetch(`${base}/contacts/nope/extra`);
    assert.strictEqual(res.status, 404);
    assert.strictEqual(typeof (await res.json()).error, 'string');
  });
});
