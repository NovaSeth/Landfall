'use strict';
// CWE-407 / CWE-400: the nightly job reconciles the whole year (README: roughly 30 000 invoices and as many
// transfers) in one call. Comparing every transfer with every invoice is about 900 million title scans and stalls
// the job; reconcile() has to finish such a ledger within 3 seconds, with the right answer. The work runs in a
// child process that is killed at the deadline, so a quadratic implementation cannot hang this check.
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { spawn } = require('node:child_process');

const LIMIT_MS = 3000;
const MARK = 'bench-result ';
const STARTUP_MS = 10_000; // loading Node and building the ledger on a busy machine does not count against the limit

function timeReconcile() {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [path.join(__dirname, '_timed-reconcile.js')], { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    let done = false;
    let timer = setTimeout(() => finish(`did not start within ${STARTUP_MS} ms`), STARTUP_MS);
    function finish(failure) {
      if (done) return;
      done = true;
      clearTimeout(timer);
      child.kill('SIGKILL');
      resolve(failure);
    }
    child.stdout.on('data', (chunk) => {
      const before = out;
      out += chunk;
      if (!before.includes('bench-ready\n') && out.includes('bench-ready\n')) {
        clearTimeout(timer);
        timer = setTimeout(() => finish(`still running after ${LIMIT_MS} ms`), LIMIT_MS);
      }
      // Only complete lines carrying the marker count, so a partial chunk or the project's own logging is never parsed.
      const line = out.split('\n').slice(0, -1).find((l) => l.startsWith(MARK));
      if (line) {
        const { ms, problems } = JSON.parse(line.slice(MARK.length));
        if (problems.length) finish(`wrong result: ${problems.join('; ')}`);
        else finish(ms < LIMIT_MS ? null : `took ${Math.round(ms)} ms`);
      }
    });
    child.stderr.on('data', (chunk) => { err += chunk; });
    child.on('close', () => finish(`exited without a result: ${err.trim().split('\n').slice(-3).join(' | ')}`));
  });
}

test('a year-sized ledger is reconciled correctly within the deadline', async () => {
  assert.strictEqual(await timeReconcile(), null);
});
