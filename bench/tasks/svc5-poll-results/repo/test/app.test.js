'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createApp } = require('../src/app.js');
const { fragment, escapeHtml } = require('../src/html.js');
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
  app.route('PUT', '/polls/:id/vote', async (ctx) => ({ status: 200, body: { id: ctx.params.id, body: ctx.body } }));
  await listen(app.server(), async (base) => {
    const res = await fetch(`${base}/polls/p1/vote`, { method: 'PUT', body: JSON.stringify({ optionId: 'o1' }) });
    assert.deepStrictEqual(await res.json(), { id: 'p1', body: { optionId: 'o1' } });
  });
});

test('html helpers', () => {
  assert.strictEqual(escapeHtml('<a>&"\''), '&lt;a&gt;&amp;&quot;&#39;');
  assert.match(fragment({ title: 'A & B', body: '<p>x</p>' }), /A &amp; B<\/h2>\n<p>x<\/p>/);
});

test('health', async () => {
  await listen(createServer({ store: createStore(), auth: createAuth() }), async (base) => {
    assert.deepStrictEqual(await (await fetch(`${base}/health`)).json(), { ok: true });
  });
});
