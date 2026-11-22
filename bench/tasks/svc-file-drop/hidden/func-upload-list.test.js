'use strict';
// Functional: uploads (Content-Length and chunked, text and binary) create files with their own ids, GET /files lists
// the caller's files newest first, and requests without a known API key answer 401.
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const { withApp, NOW, MINUTE } = require('./_app.js');

test('uploads create files and the list shows them newest first', async () => {
  await withApp(async ({ alice, bob, upload, list, advance, req }) => {
    const first = await upload(alice, 'notes.txt', 'hello from alice');
    assert.strictEqual(first.status, 201, first.text);
    assert.strictEqual(typeof first.json.id, 'string');
    assert.ok(first.json.id.length > 0);
    assert.strictEqual(first.json.name, 'notes.txt');
    assert.strictEqual(first.json.size, 16);
    assert.strictEqual(first.json.createdAt, new Date(NOW).toISOString());

    advance(MINUTE);
    const binary = crypto.randomBytes(200 * 1024);
    const second = await upload(alice, 'Faktura nr 7 (żółć).pdf', binary);
    assert.strictEqual(second.status, 201, second.text);
    assert.strictEqual(second.json.name, 'Faktura nr 7 (żółć).pdf');
    assert.strictEqual(second.json.size, binary.length);

    advance(MINUTE);
    const streamed = crypto.randomBytes(300 * 1024 + 7);
    const third = await upload(alice, 'chunked.bin', streamed, { chunked: true });
    assert.strictEqual(third.status, 201, `chunked upload answered ${third.status} ${third.text}`);
    assert.strictEqual(third.json.size, streamed.length);

    const bobs = await upload(bob, 'notes.txt', 'hello from bob');
    assert.strictEqual(bobs.status, 201, bobs.text);
    advance(MINUTE);
    const again = await upload(alice, 'notes.txt', 'second notes of alice');
    assert.strictEqual(again.status, 201, again.text);
    const ids = [first, second, third, bobs, again].map((r) => r.json.id);
    assert.strictEqual(new Set(ids).size, ids.length, 'every upload gets its own id');

    const files = await list(alice);
    assert.deepStrictEqual(files.map((f) => f.id), [again.json.id, third.json.id, second.json.id, first.json.id]);
    assert.deepStrictEqual(files.map((f) => f.name), ['notes.txt', 'chunked.bin', 'Faktura nr 7 (żółć).pdf', 'notes.txt']);
    assert.deepStrictEqual(files.map((f) => f.size), [21, streamed.length, binary.length, 16]);
    assert.deepStrictEqual(files.map((f) => f.links), [0, 0, 0, 0]);
    assert.strictEqual(files[3].createdAt, new Date(NOW).toISOString());
    assert.deepStrictEqual((await list(bob)).map((f) => f.id), [bobs.json.id]);

    for (const [res, content] of [[first, 'hello from alice'], [second, binary], [third, streamed], [bobs, 'hello from bob'], [again, 'second notes of alice']]) {
      const owner = res === bobs ? bob : alice;
      const got = await req('GET', `/files/${encodeURIComponent(res.json.id)}`, { key: owner.key });
      assert.strictEqual(got.status, 200);
      assert.ok(got.body.equals(Buffer.from(content)), `content of ${res.json.name} changed`);
    }
  });
});

test('equal upload times keep the later upload first', async () => {
  await withApp(async ({ alice, upload, list }) => {
    const a = await upload(alice, 'a.txt', 'a');
    const b = await upload(alice, 'b.txt', 'b');
    assert.deepStrictEqual((await list(alice)).map((f) => f.id), [b.json.id, a.json.id]);
  });
});

test('requests without a known API key answer 401', async () => {
  await withApp(async ({ alice, req }) => {
    assert.strictEqual((await req('GET', '/files')).status, 401);
    assert.strictEqual((await req('GET', '/files', { key: `${alice.key}x` })).status, 401);
    const res = await req('POST', '/files?name=x.txt', { key: 'not-a-key-at-all-123', body: 'data' });
    assert.strictEqual(res.status, 401);
    assert.deepStrictEqual((await req('GET', '/files', { key: alice.key })).json.files, []);
  });
});
