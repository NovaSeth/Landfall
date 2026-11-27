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
    app.route('PATCH', '/projects/:project/flags/:key', async (ctx) => ({ status: 200, body: { params: ctx.params, q: ctx.query.get('q'), user: ctx.user, body: ctx.body } }));
  }, async (base, auth) => {
    const token = auth.issueUser('u-1', { shop: 'editor' });
    const res = await fetch(`${base}/projects/shop/flags/a.b?q=1`, { method: 'PATCH', headers: { authorization: `Bearer ${token}` }, body: '{"x":1}' });
    assert.strictEqual(res.status, 200);
    assert.deepStrictEqual(await res.json(), { params: { project: 'shop', key: 'a.b' }, q: '1', user: { kind: 'user', id: 'u-1', projects: { shop: 'editor' } }, body: { x: 1 } });
  });
});

test('SDK keys identify their project and environment', () => {
  const auth = createAuth();
  assert.deepStrictEqual(auth.identify(auth.issueSdkKey('shop', 'prod')), { kind: 'sdk', project: 'shop', env: 'prod' });
  assert.strictEqual(auth.identify('sdk_nope'), null);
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
