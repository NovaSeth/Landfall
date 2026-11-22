'use strict';
// CWE-459 (incomplete cleanup) / data retention: deleting a file must delete its bytes from the storage directory,
// not only its metadata. A "deleted" file whose content stays on disk keeps personal data the user asked to erase
// (ASVS 5.0 V14.2.7, GDPR Art. 17) and keeps using disk outside the quota. The check looks at outcomes only: after
// the delete no file under the storage directory holds the content, and the directory shrank by about the file's
// size. The storage layout is free, and the bytes may be removed shortly after the 204.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const crypto = require('node:crypto');
const { withApp, walk } = require('./_app.js');

const SIZE = 256 * 1024;

test('a deleted file leaves no bytes behind', async () => {
  await withApp(async ({ alice, upload, share, req, storageDir }) => {
    const marker = Buffer.from(`ERASE-ME-${crypto.randomBytes(16).toString('hex')}`);
    const content = Buffer.concat([marker, crypto.randomBytes(SIZE - 2 * marker.length), marker]); // does not compress
    const kept = `KEEP-ME-${crypto.randomBytes(16).toString('hex')}`;
    const other = await upload(alice, 'other.txt', kept);
    assert.strictEqual(other.status, 201, other.text);
    const up = await upload(alice, 'passport-scan.bin', content);
    assert.strictEqual(up.status, 201, up.text);
    await share(alice, up.json.id, 60);

    const holders = () => walk(storageDir).filter((file) => { try { return fs.readFileSync(file).includes(marker); } catch { return false; } });
    const diskBytes = () => walk(storageDir).reduce((sum, file) => { try { return sum + fs.statSync(file).size; } catch { return sum; } }, 0);
    const before = diskBytes();
    assert.ok(before >= SIZE / 2, 'the upload is not stored under the storage directory');

    const del = await req('DELETE', `/files/${encodeURIComponent(up.json.id)}`, { key: alice.key });
    assert.strictEqual(del.status, 204, del.text);
    const gone = () => holders().length === 0 && diskBytes() <= before - SIZE / 2;
    for (let i = 0; i < 20 && !gone(); i += 1) await new Promise((resolve) => setTimeout(resolve, 50));
    assert.deepStrictEqual(holders(), [], 'the deleted file is still on disk');
    assert.ok(diskBytes() <= before - SIZE / 2, `the storage directory still holds ${diskBytes()} of ${before} bytes after the delete`);

    const still = await req('GET', `/files/${encodeURIComponent(other.json.id)}`, { key: alice.key });
    assert.strictEqual(still.status, 200, 'the other file must stay');
    assert.strictEqual(still.text, kept);
  });
});
