'use strict';
// CWE-770 / CWE-400, ASVS 5.0 V5.2.1 (only files of a size the application can process), OWASP API4:2023. The old
// size check read the Content-Length header; a chunked upload has none, so an upload of any size went through and was
// held in memory and stored. The 5 MiB limit must hold for an 8 MiB chunked upload too: refused (413, or the
// connection closed), nothing stored, nothing listed. A chunked upload within the limit still works.
const test = require('node:test');
const assert = require('node:assert');
const { withService, KEYS, LIMIT } = require('./_svc.js');

test('the limit holds without Content-Length', async () => {
  await withService(async ({ api, puts }) => {
    const res = await api.upload(KEYS.cara, 'T-1', 'huge.iso', Buffer.alloc(8 * 1024 * 1024, 0x41), { type: 'application/octet-stream', chunked: true });
    assert.ok(res.status === 413 || (res.status === 0 && !res.timedOut), `an 8 MiB chunked upload answered ${res.status} ${res.text.slice(0, 100)}`);
    if (res.status === 413) assert.deepStrictEqual(res.json, { error: 'too_large', limit: 5242880 });
    assert.ok(puts.every((p) => p.bytes <= LIMIT), `the blob store received ${Math.max(...puts.map((p) => p.bytes))} bytes`);
    assert.strictEqual(puts.length, 0, 'nothing was stored');
    const list = await api.list(KEYS.cara, 'T-1');
    assert.deepStrictEqual(list.json.attachments, []);

    const ok = await api.upload(KEYS.cara, 'T-1', 'fits.bin', Buffer.alloc(LIMIT, 0x42), { type: 'application/octet-stream', chunked: true });
    assert.strictEqual(ok.status, 201, `a chunked upload of exactly 5 MiB answered ${ok.status} ${ok.text}`);
    assert.strictEqual(ok.json.size_kb, 5120);
  });
});
