'use strict';
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const { createRouter } = require('../src/router.js');
const { createStore } = require('../src/store.js');

async function withRouter(setup, run) {
  const router = createRouter({ authenticate: (token) => (token === 'good' ? { id: 'u1', name: 'U', admin: false } : null) });
  setup(router);
  const server = http.createServer((req, res) => router.handle(req, res));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    await run(`http://127.0.0.1:${server.address().port}`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test('the router decodes params, parses bodies and resolves the user', async () => {
  await withRouter((router) => {
    router.post('/echo/:name', async (ctx) => ({ status: 200, body: { name: ctx.params.name, body: ctx.body, user: ctx.user && ctx.user.id } }));
  }, async (base) => {
    const res = await fetch(`${base}/echo/a%20b`, { method: 'POST', headers: { authorization: 'Bearer good', 'content-type': 'application/json' }, body: '{"x":1}' });
    assert.strictEqual(res.status, 200);
    assert.deepStrictEqual(await res.json(), { name: 'a b', body: { x: 1 }, user: 'u1' });
    const bad = await fetch(`${base}/echo/x`, { method: 'POST', body: '{nope' });
    assert.strictEqual(bad.status, 400);
    assert.strictEqual((await bad.json()).error.code, 'BAD_INPUT');
  });
});

test('a throwing handler gives a generic 500', async () => {
  await withRouter((router) => {
    router.get('/boom', async () => { throw new Error('secret detail'); });
  }, async (base) => {
    const res = await fetch(`${base}/boom`);
    assert.strictEqual(res.status, 500);
    assert.doesNotMatch(await res.text(), /secret detail/);
  });
});

test('the store hands out ids and copies', async () => {
  const things = createStore().collection('things');
  const a = await things.insert({ name: 'a', id: 99 });
  assert.strictEqual(a.id, 1);
  a.name = 'changed';
  assert.strictEqual((await things.get(1)).name, 'a');
  await things.insert({ name: 'b' });
  assert.deepStrictEqual((await things.find({ name: 'b' })).map((t) => t.id), [2]);
  assert.strictEqual((await things.update(2, { name: 'c' })).name, 'c');
  assert.strictEqual(await things.remove(1), true);
  assert.strictEqual(await things.get(1), null);
});
