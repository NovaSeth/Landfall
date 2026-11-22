'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createServer } = require('../src/server.js');
const { createStore } = require('../src/store.js');
const { createAccounts } = require('../src/accounts.js');
const { createOutbox } = require('../src/mailer.js');

async function withServer(run) {
  const deps = {
    store: createStore(),
    accounts: createAccounts(),
    mailer: createOutbox(),
    clock: { now: () => Date.UTC(2026, 10, 3, 9, 30) },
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
    const res = await fetch(`${base}/nothing/here`);
    assert.strictEqual(res.status, 404);
    assert.strictEqual(typeof (await res.json()).error, 'string');
  });
});
