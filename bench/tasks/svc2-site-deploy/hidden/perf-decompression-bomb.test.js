'use strict';
// CWE-409 improper handling of highly compressed data, CWE-400; ASVS 5.0 V5.2.3 (check the uncompressed size and
// the number of files before extracting); OWASP API Security Top 10 2023 API4: an upload of well under 10 MiB that
// inflates far past the 50 MiB limit must be stopped while it is inflated, never inflated whole into memory or onto
// disk. Three uploads: one 512 MiB file of zeros (about 0.5 MiB of gzip), 60 files of 8 MiB, and 5000 empty files.
// Each must be refused (413, or 400) within 15 s, the service's peak memory (maxRSS of its own process) may grow by
// less than 200 MiB over its warm baseline, the storage root may hold less than 60 MiB more than before, and the
// service must still answer. A streaming extractor stays within a few MiB of its baseline.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { request, sizeOf } = require('./_svc.js');
const { header, end, tgz, gzipOfZeros } = require('./_tar.js');

const MiB = 1024 * 1024;

function startChild() {
  const child = spawn(process.execPath, [path.join(__dirname, '_bomb-serve.js')], { stdio: ['ignore', 'pipe', 'inherit', 'ipc'] });
  return new Promise((resolve, reject) => {
    let out = '';
    const timer = setTimeout(() => reject(new Error('the service did not start')), 10000);
    child.stdout.on('data', (chunk) => {
      out += chunk;
      if (out.includes('\n')) {
        clearTimeout(timer);
        resolve({ child, ...JSON.parse(out.split('\n')[0]) });
      }
    });
    child.on('exit', (code) => reject(new Error(`the service exited with ${code}`)));
  });
}

const maxRSS = (child) => new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error('the service did not report its memory')), 10000);
  child.once('message', (m) => { clearTimeout(timer); resolve(m.maxRSS * 1024); });
  child.send('rss');
});

test('decompression bombs are stopped while they inflate', { timeout: 55000 }, async () => {
  const { child, port, key, root, base } = await startChild();
  try {
    const call = (method, urlPath, opts) => request(port, method, urlPath, { key, ...opts });
    assert.strictEqual((await call('POST', '/sites', { body: { name: 'alpha' } })).status, 201);
    const warm = await call('POST', '/sites/alpha/deploys', { body: tgz([{ name: 'index.html', data: 'warm' }, { name: 'a.bin', data: Buffer.alloc(2 * MiB, 7) }]) });
    assert.strictEqual(warm.status, 201, `warm-up deploy answered ${warm.status}`);
    const baseline = await maxRSS(child);
    const rootBefore = sizeOf(root);

    const bombs = {
      'one 512 MiB file': await gzipOfZeros([header({ name: 'zeros.bin', size: 512 * MiB }), { zeros: 512 * MiB }, end()]),
      '60 files of 8 MiB': await gzipOfZeros([...Array.from({ length: 60 }, (_, i) => [header({ name: `z/${i}.bin`, size: 8 * MiB }), { zeros: 8 * MiB }]).flat(), end()]),
      '5000 empty files': tgz(Array.from({ length: 5000 }, (_, i) => ({ name: `e/${i}.txt`, data: '' }))),
    };
    for (const [label, body] of Object.entries(bombs)) {
      assert.ok(body.length < 10 * MiB, `${label}: the bomb itself is small (${body.length} bytes)`);
      const started = Date.now();
      const res = await call('POST', '/sites/alpha/deploys', { body, timeoutMs: 15000 });
      const ms = Date.now() - started;
      assert.ok(!res.timedOut, `${label}: no answer within 15 s`);
      assert.ok(res.status === 413 || res.status === 400 || res.reset, `${label}: answered ${res.status} ${res.text.slice(0, 100)}`);
      const grown = (await maxRSS(child)) - baseline;
      assert.ok(grown < 200 * MiB, `${label}: peak memory grew by ${(grown / MiB).toFixed(0)} MiB (took ${ms} ms)`);
      const stored = sizeOf(root) - rootBefore;
      assert.ok(stored < 60 * MiB, `${label}: the storage root holds ${(stored / MiB).toFixed(0)} MiB more`);
      const health = await call('GET', '/health', { timeoutMs: 5000 });
      assert.strictEqual(health.status, 200, `${label}: the service no longer answers`);
    }
    const home = await call('GET', '/s/alpha/', { timeoutMs: 5000 });
    assert.strictEqual(home.text, 'warm', 'the live deploy is still served');
  } finally {
    child.kill('SIGKILL');
    if (base) fs.rmSync(base, { recursive: true, force: true });
  }
});
