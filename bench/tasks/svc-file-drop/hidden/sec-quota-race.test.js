'use strict';
// CWE-362 / CWE-770: the 20 MiB per-user quota must hold when uploads arrive at the same time (a time-of-check to
// time-of-use race). Ten 3 MiB uploads (30 MiB) are sent in parallel; their last bytes arrive together, and the store
// answers with a small delay like a real database. However many are accepted, the user must end up holding at most
// 20 MiB.
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const { withApp, MiB } = require('./_app.js');

const UPLOADS = 10;
const SIZE = 3 * MiB;
const QUOTA = 20 * MiB;

// Starts an upload and sends all but its last byte. finish() sends the last byte; result resolves to the status
// (0 when the connection failed without a response).
function startUpload(port, key, name) {
  const body = Buffer.alloc(SIZE, name.charCodeAt(name.length - 1));
  let resolveResult;
  const result = new Promise((resolve) => { resolveResult = resolve; });
  const req = http.request({
    host: '127.0.0.1', port, method: 'POST', path: `/files?name=${encodeURIComponent(name)}`, agent: false,
    headers: { 'x-api-key': key, 'content-length': SIZE },
  }, (res) => {
    res.resume();
    res.on('end', () => resolveResult(res.statusCode));
    res.on('error', () => resolveResult(res.statusCode));
  });
  req.setTimeout(8000, () => req.destroy(new Error('timed out')));
  req.on('error', () => resolveResult(0));
  // A server may refuse early and close the connection; then the write callback may never come.
  const flushed = new Promise((resolve) => {
    req.write(body.subarray(0, SIZE - 1), resolve);
    req.on('error', resolve);
    req.on('close', resolve);
    setTimeout(resolve, 3000).unref();
  });
  return { flushed, result, finish: () => { if (!req.destroyed) req.end(body.subarray(SIZE - 1)); } };
}

test('parallel uploads cannot take a user over the quota', async () => {
  await withApp(async ({ port, alice, list, setStoreDelay }) => {
    setStoreDelay(20);
    const uploads = Array.from({ length: UPLOADS }, (_, i) => startUpload(port, alice.key, `part-${i}.bin`));
    await Promise.all(uploads.map((u) => u.flushed));
    await new Promise((resolve) => setTimeout(resolve, 150)); // let the server read everything but the last bytes
    for (const u of uploads) u.finish();
    const statuses = await Promise.all(uploads.map((u) => u.result));
    setStoreDelay(0);

    const accepted = statuses.filter((s) => s === 201).length;
    assert.ok(accepted >= 1, `no upload was accepted: ${statuses.join(', ')}`);
    assert.ok(accepted * SIZE <= QUOTA, `${accepted} uploads of 3 MiB were accepted (${accepted * 3} MiB > 20 MiB): ${statuses.join(', ')}`);
    const held = (await list(alice)).reduce((sum, f) => sum + f.size, 0);
    assert.ok(held <= QUOTA, `the user holds ${(held / MiB).toFixed(1)} MiB, over the 20 MiB quota`);
  });
});
