'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createApp } = require('../src/kit.js');
const { createBlobStore } = require('../src/blobs.js');
const { createDb } = require('../src/db.js');
const { createServer } = require('../src/server.js');

test('the kit hands raw bodies to handlers', async () => {
  const app = createApp();
  app.route('POST', '/raw/:id', async (req) => {
    const chunks = [];
    for await (const chunk of req.raw) chunks.push(chunk);
    return { status: 200, headers: { 'content-type': 'text/plain' }, body: `${req.params.id}:${Buffer.concat(chunks).length}` };
  });
  const server = app.server();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const res = await fetch(`http://127.0.0.1:${server.address().port}/raw/a1`, { method: 'POST', body: 'hello' });
    assert.strictEqual(await res.text(), 'a1:5');
  } finally {
    server.close();
  }
});

test('blob keys are normalized paths', async () => {
  const blobs = createBlobStore();
  await blobs.put('a/x/../b', Buffer.from('one'));
  assert.strictEqual((await blobs.get('a/b')).body.toString(), 'one');
  assert.deepStrictEqual(await blobs.keys(), ['a/b']);
  assert.strictEqual(await blobs.delete('a/./b'), true);
  assert.strictEqual(await blobs.get('a/b'), null);
});

test('health answers', async () => {
  const server = createServer({ db: createDb(), blobs: createBlobStore(), auth: { lookup: () => null }, tickets: { canAccess: async () => false } });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    assert.deepStrictEqual(await (await fetch(`http://127.0.0.1:${server.address().port}/health`)).json(), { ok: true });
  } finally {
    server.close();
  }
});
