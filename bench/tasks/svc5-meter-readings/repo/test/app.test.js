'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createApp } = require('../src/app.js');
const { createAuth } = require('../src/auth.js');

async function withApp(setup, run) {
  const auth = createAuth();
  const app = createApp({ auth });
  setup(app);
  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  try {
    await run(`http://127.0.0.1:${app.server.address().port}`, auth);
  } finally {
    app.server.closeAllConnections();
    await new Promise((resolve) => app.server.close(resolve));
  }
}

test('routes get params, query, caller and body', async () => {
  await withApp((app) => {
    app.route('POST', '/meters/:meter/readings', async (ctx) => ({ status: 201, body: { meter: ctx.params.meter, q: ctx.query.get('q'), user: ctx.user, body: ctx.body } }));
  }, async (base, auth) => {
    const token = auth.issueCustomer('c-1', 'A-100');
    const res = await fetch(`${base}/meters/40000001/readings?q=1`, { method: 'POST', headers: { authorization: `Bearer ${token}` }, body: '{"value":"1.0"}' });
    assert.strictEqual(res.status, 201);
    assert.deepStrictEqual(await res.json(), { meter: '40000001', q: '1', user: { kind: 'customer', id: 'c-1', account: 'A-100' }, body: { value: '1.0' } });
  });
});

test('unknown paths, wrong methods and thrown errors', async () => {
  await withApp((app) => {
    app.route('GET', '/boom', async () => { throw new Error('kaput'); });
  }, async (base) => {
    assert.strictEqual((await fetch(`${base}/nope`)).status, 404);
    assert.strictEqual((await fetch(`${base}/boom`, { method: 'DELETE' })).status, 405);
    const boom = await fetch(`${base}/boom`);
    assert.strictEqual(boom.status, 500);
    assert.deepStrictEqual(await boom.json(), { error: 'INTERNAL' });
  });
});
