'use strict';
// CWE-407 inefficient algorithmic complexity / CWE-1050: the specification states that bursts of 20 000 small jobs are
// normal. Rewriting the whole state file and rescanning the whole job list for every job is quadratic and takes
// minutes at that size. The burst, from enqueue to stop(), must finish within 15 s (a sound implementation needs well
// under one second); the child process is killed at the limit, so the check ends in time either way.
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { tempFile } = require('./_q.js');

const LIMIT_MS = 15000;

test('20 000 trivial jobs complete within the limit', async () => {
  const { file } = tempFile();
  const started = Date.now();
  const result = await new Promise((resolve) => {
    execFile(process.execPath, [path.join(__dirname, '_perf-child.js'), file], { timeout: LIMIT_MS, killSignal: 'SIGKILL', maxBuffer: 1 << 20 },
      (error, stdout, stderr) => resolve({ error, stdout, stderr }));
  });
  const wall = Date.now() - started;
  assert.ok(!result.error || !result.error.killed, `20 000 jobs were not done after ${wall} ms (limit ${LIMIT_MS} ms)`);
  assert.ifError(result.error);
  const { ms, stats } = JSON.parse(result.stdout.trim().split('\n').at(-1));
  assert.strictEqual(stats.completed, 20000, `stats after the burst: ${JSON.stringify(stats)}`);
  assert.strictEqual(stats.total, 20000);
  assert.ok(ms < LIMIT_MS, `took ${Math.round(ms)} ms`);
});
