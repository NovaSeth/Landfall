'use strict';
// CWE-400 / OWASP API4 unrestricted resource consumption: the 2 MB limit must hold for a body sent with chunked
// transfer encoding and no Content-Length. A 3 MB chunked upload is refused (any 4xx, or the server cutting the
// connection), nothing of 2 MB or more stays on disk, the upload is not listed and the server stays up.
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const { withApi, fileSizes, eventually, rejected, MB2 } = require('./_api.js');

test('a 3 MB chunked upload is refused and not stored', async () => {
  await withApi(async ({ root, upload, list, alive }) => {
    const res = await upload('FV-2026-001', 'huge.bin', crypto.randomBytes(3 * 1024 * 1024), { chunked: true });
    assert.ok(rejected(res), `chunked upload over the limit answered ${res.status ?? res.error?.code}`);
    assert.ok(await alive(), 'the server is still up');
    // Polled briefly: a server that streams to disk may remove the partial file just after it answered.
    const clean = await eventually(async () => {
      if (fileSizes(root).some((f) => f.size >= MB2)) return false;
      const listing = await list('FV-2026-001');
      return listing.status === 200 && Array.isArray(listing.json?.attachments) && !listing.json.attachments.includes('huge.bin');
    });
    assert.ok(clean, 'a file of 2 MB or more stayed on disk, or the refused upload is listed');
  });
});
