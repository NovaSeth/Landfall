'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createServer } = require('../src/server.js');
const { createStore } = require('../src/store.js');
const { createDirectory } = require('../src/directory.js');

async function withServer(run) {
  const directory = createDirectory();
  const keys = { ada: directory.addUser({ id: 'ada', tenant: 'acme', admin: true }) };
  let next = 0;
  const server = createServer({
    store: createStore(),
    directory,
    clock: { now: () => Date.UTC(2026, 10, 2, 9, 30) },
    newId: () => `id-${(next += 1)}`,
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    await run(`http://127.0.0.1:${server.address().port}`, keys);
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

test('unknown routes answer 404 as JSON', async () => {
  await withServer(async (base, keys) => {
    const res = await fetch(`${base}/nope/extra`, { headers: { authorization: `Bearer ${keys.ada}` } });
    assert.strictEqual(res.status, 404);
    assert.strictEqual(typeof (await res.json()).error, 'string');
  });
});
