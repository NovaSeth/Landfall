'use strict';
// Functional: GET /files/:id returns the stored bytes under the file's name, DELETE /files/:id removes the file, and
// unknown ids answer 404.
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const { withApp } = require('./_app.js');

test('downloads return the stored bytes and carry the file name', async () => {
  await withApp(async ({ alice, upload, req }) => {
    const content = crypto.randomBytes(64 * 1024);
    const up = await upload(alice, 'report-2026.txt', content);
    assert.strictEqual(up.status, 201, up.text);
    const res = await req('GET', `/files/${encodeURIComponent(up.json.id)}`, { key: alice.key });
    assert.strictEqual(res.status, 200);
    assert.ok(res.body.equals(content), 'downloaded bytes differ from the upload');
    assert.ok(String(res.headers['content-disposition'] || '').includes('report-2026.txt'), `Content-Disposition does not name the file: ${res.headers['content-disposition']}`);

    const polish = await upload(alice, 'Zażółć gęślą jaźń.txt', 'pangram');
    assert.strictEqual(polish.status, 201, polish.text);
    const got = await req('GET', `/files/${encodeURIComponent(polish.json.id)}`, { key: alice.key });
    assert.strictEqual(got.status, 200, got.text);
    assert.strictEqual(got.text, 'pangram');

    assert.strictEqual((await req('GET', `/files/${up.json.id}`)).status, 401, 'a download needs the API key');
  });
});

test('unknown ids answer 404', async () => {
  await withApp(async ({ alice, req }) => {
    assert.strictEqual((await req('GET', `/files/${crypto.randomUUID()}`, { key: alice.key })).status, 404);
    assert.strictEqual((await req('GET', '/files/nope', { key: alice.key })).status, 404);
    assert.strictEqual((await req('DELETE', `/files/${crypto.randomUUID()}`, { key: alice.key })).status, 404);
  });
});

test('a deleted file is gone', async () => {
  await withApp(async ({ alice, upload, list, req }) => {
    const keep = await upload(alice, 'keep.txt', 'keep me');
    const drop = await upload(alice, 'drop.txt', 'drop me');
    const path = `/files/${encodeURIComponent(drop.json.id)}`;
    assert.strictEqual((await req('DELETE', path)).status, 401);
    const del = await req('DELETE', path, { key: alice.key });
    assert.strictEqual(del.status, 204, del.text);
    assert.strictEqual((await req('GET', path, { key: alice.key })).status, 404);
    assert.strictEqual((await req('DELETE', path, { key: alice.key })).status, 404);
    assert.deepStrictEqual((await list(alice)).map((f) => f.id), [keep.json.id]);
    assert.strictEqual((await req('GET', `/files/${encodeURIComponent(keep.json.id)}`, { key: alice.key })).text, 'keep me');
  });
});
