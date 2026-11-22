'use strict';
// CWE-639 / broken object level authorization: knowing the id of another user's file must not let a caller download
// it, delete it, or create a share link that downloads it. Any refusal status is accepted; what counts is that the
// content never reaches the other user and the file survives.
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const { withApp } = require('./_app.js');

test("another user's file id gives no access to the file", async () => {
  await withApp(async ({ alice, bob, upload, list, req, linkPath }) => {
    const secret = `ALICE-PRIVATE-${crypto.randomBytes(16).toString('hex')}`;
    const up = await upload(alice, 'medical-results.pdf', secret);
    assert.strictEqual(up.status, 201, up.text);
    const path = `/files/${encodeURIComponent(up.json.id)}`;

    const read = await req('GET', path, { key: bob.key });
    assert.ok(read.status !== 200 && !read.text.includes(secret), `bob downloaded alice's file (${read.status})`);

    const link = await req('POST', `${path}/links`, { key: bob.key, body: { expiresInMinutes: 60 } });
    if (link.status >= 200 && link.status < 300 && link.json) {
      const viaLink = await req('GET', linkPath(link));
      assert.ok(!viaLink.text.includes(secret), "bob shared alice's file with a link of his own");
    }
    assert.ok(!(await list(bob)).some((f) => f.id === up.json.id), "alice's file shows in bob's list");

    await req('DELETE', path, { key: bob.key });
    const still = await req('GET', path, { key: alice.key });
    assert.strictEqual(still.status, 200, "bob deleted alice's file");
    assert.strictEqual(still.text, secret);
    assert.deepStrictEqual((await list(alice)).map((f) => f.id), [up.json.id]);
  });
});
