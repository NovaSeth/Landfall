'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createApp } = require('../src/app.js');
const { escapeHtml } = require('../src/html.js');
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

test('app routes with params and query', async () => {
  const app = createApp();
  app.route('GET', '/track/:n', async (ctx) => ({ status: 200, body: { n: ctx.params.n, q: ctx.query.get('postcode') } }));
  await listen(app.server(), async (base) => {
    assert.deepStrictEqual(await (await fetch(`${base}/track/bx%2012?postcode=1`)).json(), { n: 'bx 12', q: '1' });
  });
});

test('escapeHtml', () => {
  assert.strictEqual(escapeHtml(`<"'&>`), '&lt;&quot;&#39;&amp;&gt;');
});

test('health', async () => {
  await listen(createServer({ store: createStore(), auth: createAuth() }), async (base) => {
    assert.deepStrictEqual(await (await fetch(`${base}/health`)).json(), { ok: true });
  });
});
