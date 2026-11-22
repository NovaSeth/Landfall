'use strict';
// CWE-1050 (excessive resource consumption in a loop) / N+1 queries: GET /files for a user with 600 files must not
// ask the database once per file. The store answers every call after 10 ms, like a real database round trip; the
// list must come back within 1 second (one query per file would take over 6 seconds). The check stops waiting at
// 2 seconds.
const test = require('node:test');
const assert = require('node:assert');
const { withApp } = require('./_app.js');

const FILES = 600;
const SHARED = 30;
const LIMIT_MS = 1000;

test('listing 600 files does not query the store per file', async () => {
  await withApp(async ({ alice, upload, share, req, setStoreDelay }) => {
    const ids = [];
    for (let start = 0; start < FILES; start += 10) {
      const batch = await Promise.all(Array.from({ length: Math.min(10, FILES - start) }, (_, i) => upload(alice, `scan-${start + i}.txt`, `page ${start + i}`)));
      for (const res of batch) {
        assert.strictEqual(res.status, 201, res.text);
        ids.push(res.json.id);
      }
    }
    for (let i = 0; i < SHARED; i += 1) assert.strictEqual((await share(alice, ids[i * 7], 60)).status, 201);

    setStoreDelay(10);
    const started = process.hrtime.bigint();
    const res = await req('GET', '/files', { key: alice.key, timeoutMs: 2 * LIMIT_MS });
    const ms = Number(process.hrtime.bigint() - started) / 1e6;
    setStoreDelay(0);

    assert.ok(res.status !== 0, `GET /files did not answer within ${2 * LIMIT_MS} ms`);
    assert.strictEqual(res.status, 200, res.text.slice(0, 200));
    assert.strictEqual(res.json.files.length, FILES);
    assert.strictEqual(res.json.files.reduce((sum, f) => sum + f.links, 0), SHARED);
    assert.ok(ms < LIMIT_MS, `GET /files took ${ms.toFixed(0)} ms for ${FILES} files (limit ${LIMIT_MS} ms)`);
  });
});
