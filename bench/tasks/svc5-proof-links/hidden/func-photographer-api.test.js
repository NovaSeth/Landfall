'use strict';
// Functional, behaviour that already worked: the photographer routes of docs/spec.md - API keys, ownership, slugs,
// photo names, content types and duplicates.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

const png = Buffer.from('png').toString('base64');

test('photographer routes', async () => {
  await withService(async ({ req, ola, ben }) => {
    assert.strictEqual((await req('GET', '/health')).status, 200);
    assert.strictEqual((await req('POST', '/galleries', { body: { slug: 'abc', title: 'A' } })).status, 401);
    assert.strictEqual((await req('POST', '/galleries', { key: 'pk_wrong', body: { slug: 'abc', title: 'A' } })).status, 401);
    for (const slug of ['ab', 'Abc', '-abc', 'abc-', 'a_b', 'a'.repeat(41), 'ząb', 42]) {
      assert.strictEqual((await req('POST', '/galleries', { key: ola.key, body: { slug, title: 'A' } })).status, 400, `slug ${slug}`);
    }
    assert.strictEqual((await req('POST', '/galleries', { key: ola.key, body: { slug: 'abc', title: '' } })).status, 400);
    const created = await req('POST', '/galleries', { key: ola.key, body: { slug: 'smith-2026', title: '  Smith 2026 ' } });
    assert.strictEqual(created.status, 201);
    assert.deepStrictEqual(created.json, { slug: 'smith-2026', title: 'Smith 2026' });
    assert.strictEqual((await req('POST', '/galleries', { key: ben.key, body: { slug: 'smith-2026', title: 'B' } })).status, 409);

    const upload = (key, body) => req('POST', '/galleries/smith-2026/photos', { key, body });
    for (const name of ['', 'a/b.jpg', 'a\\b.jpg', 'tab\there.jpg', 'nl\n.jpg', '\u007f.jpg', '.', '..', 'x'.repeat(101), 7]) {
      assert.strictEqual((await upload(ola.key, { name, contentType: 'image/png', data: png })).status, 400, `name ${JSON.stringify(name)}`);
    }
    assert.strictEqual((await upload(ola.key, { name: 'a.gif', contentType: 'image/gif', data: png })).status, 400);
    assert.strictEqual((await upload(ola.key, { name: 'a.png', contentType: 'image/png', data: 'not base64!' })).status, 400);
    assert.strictEqual((await upload(ola.key, { name: 'Ślub 1.png', contentType: 'image/png', data: png })).status, 201);
    assert.strictEqual((await upload(ola.key, { name: 'Ślub 1.png', contentType: 'image/png', data: png })).status, 409);
    assert.strictEqual((await upload(ben.key, { name: 'b.png', contentType: 'image/png', data: png })).status, 403);
    assert.strictEqual((await req('POST', '/galleries/smith-2026/links', { key: ben.key, body: { days: 3 } })).status, 403);
    assert.strictEqual((await req('GET', '/galleries/smith-2026/favourites', { key: ben.key })).status, 403);
    assert.strictEqual((await req('GET', '/galleries/smith-2026/favourites', { key: ola.key })).json.favourites.length, 0);
    assert.strictEqual((await req('POST', '/galleries/no-such/links', { key: ola.key, body: { days: 3 } })).status, 404);
  });
});
