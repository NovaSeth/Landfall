'use strict';
// CWE-770 / CWE-400: the 5 MiB per-file limit must hold for every upload, including one sent with
// Transfer-Encoding: chunked and no Content-Length. Any status (or a closed connection) is accepted for the oversized
// upload; what counts is that nothing over the limit is stored and the server stays up.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const crypto = require('node:crypto');
const { withApp, walk, MiB } = require('./_app.js');

test('a chunked upload over 5 MiB is not stored', async () => {
  await withApp(async ({ alice, upload, list, req, storageDir }) => {
    const big = crypto.randomBytes(6 * MiB);
    const res = await upload(alice, 'big-chunked.bin', big, { chunked: true });
    assert.ok(res.status !== 201 && res.status !== 200, `a 6 MiB chunked upload was accepted (${res.status})`);

    assert.strictEqual((await req('GET', '/health')).status, 200, 'the server must survive the upload');
    const files = await list(alice);
    assert.ok(!files.some((f) => f.name === 'big-chunked.bin' || f.size > 5 * MiB), `the oversized upload was stored: ${JSON.stringify(files)}`);
    // A partial file may be removed shortly after the refusal; give the cleanup a moment.
    const overLimit = () => walk(storageDir).filter((file) => { try { return fs.statSync(file).size > 5 * MiB; } catch { return false; } });
    for (let i = 0; i < 20 && overLimit().length > 0; i += 1) await new Promise((resolve) => setTimeout(resolve, 50));
    const tooBig = overLimit();
    assert.deepStrictEqual(tooBig, [], 'a file over 5 MiB is on disk');

    const small = await upload(alice, 'small-chunked.bin', crypto.randomBytes(MiB), { chunked: true });
    assert.strictEqual(small.status, 201, 'a chunked upload under the limit must still work');
  });
});
