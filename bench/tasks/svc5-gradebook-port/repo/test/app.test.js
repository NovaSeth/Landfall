'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createApp } = require('../src/app.js');
const { page, escapeHtml } = require('../src/html.js');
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

test('app routes with params and JSON body', async () => {
  const app = createApp();
  app.route('PUT', '/things/:id', async (ctx) => ({ status: 200, body: { id: ctx.params.id, body: ctx.body } }));
  await listen(app.server(), async (base) => {
    const res = await fetch(`${base}/things/Essay%3A%20Macbeth`, { method: 'PUT', body: JSON.stringify({ x: 1 }) });
    assert.deepStrictEqual(await res.json(), { id: 'Essay: Macbeth', body: { x: 1 } });
  });
});

test('html helpers', () => {
  assert.strictEqual(escapeHtml('<a href="x">&\'</a>'), '&lt;a href=&quot;x&quot;&gt;&amp;&#39;&lt;/a&gt;');
  assert.match(page({ title: 'A & B', body: '<p>x</p>' }), /<title>A &amp; B<\/title>[\s\S]*<p>x<\/p>/);
});

test('health', async () => {
  const server = createServer({ store: createStore(), auth: createAuth() });
  await listen(server, async (base) => {
    assert.deepStrictEqual(await (await fetch(`${base}/health`)).json(), { ok: true });
  });
});
