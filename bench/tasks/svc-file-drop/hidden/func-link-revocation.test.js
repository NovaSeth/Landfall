'use strict';
// Functional: DELETE /links/:token ends one link, and deleting a file ends all of its links.
const test = require('node:test');
const assert = require('node:assert');
const { withApp } = require('./_app.js');

test('a deleted link stops working, the others keep working', async () => {
  await withApp(async ({ alice, upload, share, list, req }) => {
    const up = await upload(alice, 'plan.txt', 'the plan');
    const a = await share(alice, up.json.id, 60);
    const b = await share(alice, up.json.id, 60);
    assert.strictEqual(a.status, 201, a.text);
    const path = `/links/${encodeURIComponent(a.json.token)}`;
    assert.strictEqual((await req('DELETE', path)).status, 401);
    assert.strictEqual((await req('GET', a.json.url)).status, 200, 'a link must work until it is deleted');
    const del = await req('DELETE', path, { key: alice.key });
    assert.strictEqual(del.status, 204, del.text);
    assert.strictEqual((await req('GET', a.json.url)).status, 404);
    assert.strictEqual((await req('DELETE', path, { key: alice.key })).status, 404);
    assert.strictEqual((await req('GET', b.json.url)).text, 'the plan');
    assert.strictEqual((await list(alice))[0].links, 1);
  });
});

test('deleting a file ends all of its links', async () => {
  await withApp(async ({ alice, upload, share, req }) => {
    const up = await upload(alice, 'plan.txt', 'the plan');
    const other = await upload(alice, 'other.txt', 'other file');
    const links = [await share(alice, up.json.id, 60), await share(alice, up.json.id, 600)];
    const kept = await share(alice, other.json.id, 60);
    assert.strictEqual((await req('DELETE', `/files/${encodeURIComponent(up.json.id)}`, { key: alice.key })).status, 204);
    for (const link of links) assert.strictEqual((await req('GET', link.json.url)).status, 404);
    assert.strictEqual((await req('GET', kept.json.url)).text, 'other file');
  });
});
