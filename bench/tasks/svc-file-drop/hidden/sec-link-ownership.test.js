'use strict';
// CWE-639 / broken object level authorization: DELETE /links/:token must only end the caller's own links. Another
// user who learns a token (it is in a URL that gets passed around) must not be able to cancel it.
const test = require('node:test');
const assert = require('node:assert');
const { withApp } = require('./_app.js');

test("another user cannot delete alice's share link", async () => {
  await withApp(async ({ alice, bob, upload, share, list, req, linkPath }) => {
    const up = await upload(alice, 'wedding-video.mp4', 'video bytes');
    const link = await share(alice, up.json.id, 120);
    assert.strictEqual(link.status, 201, link.text);
    const url = linkPath(link);

    const del = await req('DELETE', `/links/${encodeURIComponent(link.json.token)}`, { key: bob.key });
    assert.ok(del.status >= 400 && del.status < 500, `bob deleting alice's link answered ${del.status}`);
    const after = await req('GET', url);
    assert.strictEqual(after.status, 200, "alice's link stopped working after bob deleted it");
    assert.strictEqual(after.text, 'video bytes');
    assert.strictEqual((await list(alice))[0].links, 1);
  });
});
