'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createApp } = require('../src/kit.js');
const { createDb } = require('../src/db.js');
const { createServer } = require('../src/server.js');
const { createApiKeys } = require('../src/api-keys.js');

async function listen(server) {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return `http://127.0.0.1:${server.address().port}`;
}

test('the kit routes, decodes params and parses JSON', async () => {
  const app = createApp();
  app.route('POST', '/echo/:name', async (req) => ({ status: 201, json: { name: req.params.name, body: await req.json(), q: req.query.get('q') } }));
  const server = app.server();
  const base = await listen(server);
  try {
    const res = await fetch(`${base}/echo/a%20b?q=1`, { method: 'POST', body: '{"x":1}' });
    assert.strictEqual(res.status, 201);
    assert.deepStrictEqual(await res.json(), { name: 'a b', body: { x: 1 }, q: '1' });
    assert.strictEqual((await fetch(`${base}/nothing`)).status, 404);
  } finally {
    server.close();
  }
});

test('the store filters, sorts and updates atomically', async () => {
  const db = createDb();
  const things = db.collection('things');
  await things.insertOne({ _id: 'a', n: 2, tag: 'x' });
  await things.insertOne({ _id: 'b', n: 1, tag: 'y' });
  await assert.rejects(things.insertOne({ _id: 'a' }), { code: 'E_DUPLICATE' });
  assert.deepStrictEqual((await things.find({}, { sort: { n: 1 } })).map((t) => t._id), ['b', 'a']);
  assert.deepStrictEqual((await things.find({ n: { $gte: 2 } })).map((t) => t._id), ['a']);
  const counter = await db.collection('counters').findOneAndUpdate({ _id: 'c' }, { $inc: { seq: 1 } }, { upsert: true });
  assert.deepStrictEqual(counter, { _id: 'c', seq: 1 });
  const copy = await things.findOne({ _id: 'a' });
  copy.n = 99;
  assert.strictEqual((await things.findOne({ _id: 'a' })).n, 2);
});

test('health answers without a key', async () => {
  const server = createServer({ db: createDb(), apiKeys: createApiKeys() });
  const base = await listen(server);
  try {
    const res = await fetch(`${base}/health`);
    assert.deepStrictEqual(await res.json(), { ok: true });
  } finally {
    server.close();
  }
});
