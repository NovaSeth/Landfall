'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createApp } = require('../src/app.js');
const { createServer } = require('../src/server.js');
const { createStore } = require('../src/store.js');
const { createAuth } = require('../src/auth.js');

async function listen(server, run) {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    await run(`http://127.0.0.1:${server.address().port}`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test('app routes with params, query and JSON body', async () => {
  const app = createApp();
  app.route('POST', '/things/:id', async (ctx) => ({ status: 201, body: { id: ctx.params.id, q: ctx.query.get('q'), body: ctx.body } }));
  await listen(app.server(), async (base) => {
    const res = await fetch(`${base}/things/a%20b?q=1`, { method: 'POST', body: JSON.stringify({ x: 1 }) });
    assert.strictEqual(res.status, 201);
    assert.deepStrictEqual(await res.json(), { id: 'a b', q: '1', body: { x: 1 } });
    assert.strictEqual((await fetch(`${base}/nothing`)).status, 404);
  });
});

test('health', async () => {
  const server = createServer({ store: createStore(), auth: createAuth(), clock: { now: () => Date.UTC(2026, 0, 5) } });
  await listen(server, async (base) => {
    const res = await fetch(`${base}/health`);
    assert.strictEqual(res.status, 200);
    assert.deepStrictEqual(await res.json(), { ok: true });
  });
});
