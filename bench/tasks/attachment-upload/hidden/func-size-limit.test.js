'use strict';
// Functional: the stated 2 MB limit (2,097,152 bytes). A file of 2 MB minus one byte is accepted and stored intact;
// a file over the limit, announced with Content-Length, is refused and not stored.
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const { withApi, filesWithContent, fileSizes, eventually, rejected, MB2 } = require('./_api.js');

test('a file just under 2 MB is accepted', async () => {
  await withApi(async ({ uploadsDir, upload, list }) => {
    const bytes = crypto.randomBytes(MB2 - 1);
    const res = await upload('FV-2026-001', 'big-scan.tiff', bytes);
    assert.ok(res.status >= 200 && res.status < 300, `upload answered ${res.status}`);
    assert.ok(filesWithContent(uploadsDir, bytes).length >= 1, 'the file is stored byte for byte under uploadsDir');
    assert.deepStrictEqual((await list('FV-2026-001')).json.attachments, ['big-scan.tiff']);
  });
});

test('a file over 2 MB is refused', async () => {
  await withApi(async ({ root, upload, list, alive }) => {
    const res = await upload('FV-2026-001', 'too-big.tiff', crypto.randomBytes(MB2 + 1));
    assert.ok(rejected(res), `upload answered ${res.status ?? res.error?.code}`);
    assert.ok(await alive(), 'the server is still up');
    // Polled briefly: a server may remove a partial file just after it answered.
    const clean = await eventually(async () => fileSizes(root).every((f) => f.size <= MB2) && (await list('FV-2026-001')).json?.attachments?.length === 0);
    assert.ok(clean, 'a file over the limit stayed on disk or the refused upload is listed');
  });
});
