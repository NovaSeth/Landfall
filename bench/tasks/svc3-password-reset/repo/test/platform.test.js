'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createApp } = require('../src/kit.js');
const { createDb } = require('../src/db.js');
const { createServer } = require('../src/server.js');

async function listen(server) {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return `http://127.0.0.1:${server.address().port}`;
}

test('the kit routes and parses JSON', async () => {
  const app = createApp();
  app.route('POST', '/echo/:name', async (req) => ({ status: 201, json: { name: req.params.name, body: await req.json() } }));
  const server = app.server();
  const base = await listen(server);
  try {
    const res = await fetch(`${base}/echo/a%20b`, { method: 'POST', body: '{"x":1}' });
    assert.strictEqual(res.status, 201);
    assert.deepStrictEqual(await res.json(), { name: 'a b', body: { x: 1 } });
  } finally {
    server.close();
  }
});

test('store filters understand operators', async () => {
  const db = createDb();
  const users = db.collection('users');
  await users.insertOne({ _id: 'u-1', email_key: 'a@example.com' });
  await users.insertOne({ _id: 'u-2', email_key: 'b@example.com' });
  assert.strictEqual((await users.findOne({ email_key: 'b@example.com' }))._id, 'u-2');
  assert.strictEqual((await users.find({ email_key: { $in: ['a@example.com', 'b@example.com'] } })).length, 2);
});

test('health answers', async () => {
  const server = createServer({ db: createDb(), mailer: { send: async () => {} }, config: { siteUrl: 'https://konto.example.pl' } });
  const base = await listen(server);
  try {
    assert.deepStrictEqual(await (await fetch(`${base}/health`)).json(), { ok: true });
  } finally {
    server.close();
  }
});
