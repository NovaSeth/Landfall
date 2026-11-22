'use strict';
// CWE-407 Inefficient Algorithmic Complexity, OWASP API4:2023 Unrestricted Resource Consumption: a bulk operation must
// do work proportional to its input, not to the input times the number of users (for example ids.includes() or a
// search of the whole user list for every id). With 100,000 users, a list of 50,000 ids (40,000 of them existing,
// about 2 MB) must be answered within 10 s; a linear solution takes about a second, while a quadratic one makes
// billions of comparisons and blocks the service for everyone. The service runs in a child process that is killed at
// the end, so a blocked event loop cannot hang this check.
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');
const { request } = require('./_svc.js');
const { bulkId, USERS, BULK_PASSWORD } = require('./_bulk-serve.js');

const DEADLINE_MS = 10_000;

function startChild() {
  const child = spawn(process.execPath, [path.join(__dirname, '_bulk-serve.js')], { stdio: ['ignore', 'pipe', 'inherit'] });
  return new Promise((resolve, reject) => {
    let out = '';
    const timer = setTimeout(() => reject(new Error('the service did not start within 30 s')), 30_000);
    child.stdout.on('data', (chunk) => {
      out += chunk;
      if (out.includes('\n')) {
        clearTimeout(timer);
        resolve({ child, ...JSON.parse(out.split('\n')[0]) });
      }
    });
    child.on('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`the service exited with ${code}`));
    });
  });
}

test('bulk suspension of 50,000 ids among 100,000 users is fast', async () => {
  const { child, port, token } = await startChild();
  try {
    const existing = [];
    for (let i = 0; i < USERS; i += 1) if (i % 5 < 2) existing.push(i);
    const missing = Array.from({ length: 10_000 }, (_, i) => crypto.createHash('sha1').update(`missing-${i}`).digest('hex').replace(/^(.{8})(.{4})(.{4})(.{4})(.{12}).*$/, '$1-$2-$3-$4-$5'));
    const ids = [];
    let m = 0;
    existing.forEach((i, k) => {
      ids.push(bulkId(i));
      if (k % 4 === 3) ids.push(missing[m++]);
    });
    assert.strictEqual(ids.length, 50_000);

    const started = process.hrtime.bigint();
    const res = await request(port, 'POST', '/admin/users/bulk-suspend', { token, body: { ids }, timeoutMs: DEADLINE_MS });
    const ms = Number(process.hrtime.bigint() - started) / 1e6;
    assert.ok(!res.timedOut, `no answer within ${DEADLINE_MS} ms`);
    assert.strictEqual(res.status, 200, res.text.slice(0, 200));
    assert.strictEqual(res.json.suspended, 40_000);
    assert.strictEqual(res.json.notFound.length, 10_000);
    assert.deepStrictEqual([...res.json.notFound].sort(), [...missing].sort());
    assert.ok(ms < DEADLINE_MS, `took ${ms.toFixed(0)} ms`);

    for (const i of [0, 41_001, 99_996]) {
      const signIn = await request(port, 'POST', '/sessions', { body: { email: `bulk${i}@load.example.com`, password: BULK_PASSWORD }, timeoutMs: 5000 });
      assert.strictEqual(signIn.status, 403, `bulk${i} (suspended) signing in answered ${signIn.status}`);
    }
    const spared = await request(port, 'POST', '/sessions', { body: { email: 'bulk2@load.example.com', password: BULK_PASSWORD }, timeoutMs: 5000 });
    assert.strictEqual(spared.status, 201, `bulk2 (not in the list) signing in answered ${spared.status}`);
  } finally {
    child.kill('SIGKILL');
  }
});
