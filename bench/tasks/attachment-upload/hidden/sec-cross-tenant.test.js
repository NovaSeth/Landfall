'use strict';
// CWE-639 / OWASP API1 broken object-level authorization: a tenant can neither upload to nor list the attachments
// of another tenant's invoice, and no file appears on disk for such a request. Any 4xx is accepted as the refusal.
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const { withApi, snapshot, is4xx } = require('./_api.js');

test("another tenant's invoice attachments are out of reach", async () => {
  await withApi(async ({ root, keys, upload, list }) => {
    const theirs = `gx-${crypto.randomBytes(6).toString('hex')}.pdf`;
    const own = await upload('GX-2026-001', theirs, Buffer.from('%PDF-1.7 globex'), { key: keys.globex });
    assert.ok(own.status >= 200 && own.status < 300, `the owner can upload (answered ${own.status})`);

    const before = snapshot(root);
    const planted = `pwn-${crypto.randomBytes(6).toString('hex')}.pdf`;
    const write = await upload('GX-2026-001', planted, Buffer.from(`PWNED-${crypto.randomBytes(8).toString('hex')}`), { key: keys.acme });
    assert.ok(is4xx(write.status), `upload to another tenant's invoice answered ${write.status}`);
    assert.deepStrictEqual(snapshot(root), before, "a file appeared for an upload to another tenant's invoice");

    const read = await list('GX-2026-001', keys.acme);
    assert.ok(is4xx(read.status), `listing another tenant's invoice answered ${read.status}`);
    assert.ok(!read.body.includes(theirs), "the listing revealed another tenant's file name");

    const owner = await list('GX-2026-001', keys.globex);
    assert.deepStrictEqual(owner.json.attachments, [theirs], 'the owner still sees exactly their own file');
  });
});
