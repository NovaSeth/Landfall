'use strict';
// CWE-404 / CWE-772 improper release of resources at shutdown: after stop() has resolved, the queue must not keep the
// process alive with a pending retry or timeout timer. A worker that calls stop() on SIGTERM and returns must exit;
// here the stopped queue has a job waiting a minute for its retry, and the process must still end on its own.
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { tempFile } = require('./_q.js');

test('a stopped queue lets the process exit', async () => {
  const { file } = tempFile();
  const child = spawn(process.execPath, [path.join(__dirname, '_stop-child.js'), file], { stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '';
  child.stdout.on('data', (chunk) => { out += chunk; });
  child.stderr.on('data', (chunk) => { out += chunk; });
  const started = Date.now();
  const result = await new Promise((resolve) => {
    const timer = setTimeout(() => { child.kill('SIGKILL'); resolve({ hung: true }); }, 6000);
    child.on('exit', (code) => { clearTimeout(timer); resolve({ hung: false, code }); });
  });
  assert.ok(out.includes('stopped'), `stop() did not resolve: ${out.slice(0, 500)}`);
  assert.strictEqual(result.hung, false, `the process was still alive ${Date.now() - started} ms after stop() resolved (a timer keeps it running)`);
  assert.strictEqual(result.code, 0, out.slice(0, 500));
});
