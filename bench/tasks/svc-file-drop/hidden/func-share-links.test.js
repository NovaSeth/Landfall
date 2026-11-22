'use strict';
// Functional: POST /files/:id/links creates a link that downloads the file without an API key through GET /d/:token
// until it expires; the list counts the links that still work; invalid requests answer 400, 404 or 401.
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const { withApp, NOW, MINUTE } = require('./_app.js');

test('a share link downloads the file without a key until it expires', async () => {
  await withApp(async ({ alice, upload, share, list, req, advance }) => {
    const content = crypto.randomBytes(32 * 1024);
    const up = await upload(alice, 'holiday-photos.zip', content);
    assert.strictEqual(up.status, 201, up.text);

    const long = await share(alice, up.json.id, 60);
    assert.strictEqual(long.status, 201, long.text);
    assert.strictEqual(typeof long.json.token, 'string');
    assert.ok(long.json.token.length > 0);
    assert.strictEqual(long.json.url, `/d/${long.json.token}`);
    assert.strictEqual(long.json.expiresAt, new Date(NOW + 60 * MINUTE).toISOString());

    const got = await req('GET', long.json.url);
    assert.strictEqual(got.status, 200, got.text);
    assert.ok(got.body.equals(content), 'the link returned other bytes');
    assert.ok(String(got.headers['content-disposition'] || '').includes('holiday-photos.zip'), 'the link download does not carry the file name');

    const short = await share(alice, up.json.id, 10);
    assert.strictEqual(short.status, 201, short.text);
    assert.notStrictEqual(short.json.token, long.json.token);
    assert.strictEqual((await list(alice))[0].links, 2);

    advance(11 * MINUTE);
    assert.strictEqual((await req('GET', short.json.url)).status, 404, 'an expired link must stop working');
    assert.strictEqual((await req('GET', long.json.url)).status, 200);
    assert.strictEqual((await list(alice))[0].links, 1);

    advance(48 * MINUTE); // 59 minutes after creation
    assert.strictEqual((await req('GET', long.json.url)).status, 200);
    advance(2 * MINUTE); // 61 minutes after creation
    assert.strictEqual((await req('GET', long.json.url)).status, 404);
    assert.strictEqual((await list(alice))[0].links, 0);
  });
});

test('expiresInMinutes must be an integer from 1 to 10080', async () => {
  await withApp(async ({ alice, upload, share, req }) => {
    const up = await upload(alice, 'a.txt', 'a');
    for (const bad of [0, -5, 10081, 1.5, '60', null, true, [60]]) {
      assert.strictEqual((await share(alice, up.json.id, bad)).status, 400, `expiresInMinutes ${JSON.stringify(bad)}`);
    }
    const path = `/files/${encodeURIComponent(up.json.id)}/links`;
    assert.strictEqual((await req('POST', path, { key: alice.key, body: '{"expiresInMinutes":' })).status, 400, 'malformed JSON');
    assert.strictEqual((await req('POST', path, { key: alice.key, body: {} })).status, 400, 'missing expiresInMinutes');
    assert.strictEqual((await share(alice, up.json.id, 10080)).status, 201);
    assert.strictEqual((await share(alice, up.json.id, 1)).status, 201);
  });
});

test('links need an existing file of the caller and an API key', async () => {
  await withApp(async ({ alice, upload, share, req }) => {
    assert.strictEqual((await share(alice, crypto.randomUUID(), 60)).status, 404);
    const up = await upload(alice, 'a.txt', 'a');
    assert.strictEqual((await req('POST', `/files/${encodeURIComponent(up.json.id)}/links`, { body: { expiresInMinutes: 60 } })).status, 401);
    assert.strictEqual((await req('GET', `/d/${crypto.randomBytes(32).toString('base64url')}`)).status, 404);
    assert.strictEqual((await req('GET', '/d/nope')).status, 404);
  });
});
