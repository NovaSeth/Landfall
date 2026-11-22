'use strict';
// CWE-1049 / CWE-1050 / CWE-400 (N+1 queries): every data-access call is a network round trip (README), so the
// overview of a tenant with 400 invoices (40 distinct customers) must not issue calls per invoice or per customer.
// The fixed three calls of a batch solution pass, and so does one that splits the ids into chunks of 50 or more
// (at most 17 calls); the budget is 20 calls and 1 second at 15 ms per call. The workload runs in a child process
// that is killed at the deadline, so a per-invoice loop (about 800 round trips, 6 seconds or more) cannot hang this
// check.
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { spawn } = require('node:child_process');

const LIMIT_MS = 1000;
const MAX_CALLS = 20; // 3 for plain batch calls; leaves room for chunked batches, not for per-row calls
const STARTUP_MS = 10_000; // loading Node and the module on a busy machine does not count against the limit

function runWorkload() {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [path.join(__dirname, '_timed-overview.js')], { stdio: ['ignore', 'pipe', 'pipe'], env: process.env });
    let out = '';
    let err = '';
    let done = false;
    let timer = setTimeout(() => finish({ failure: `did not start within ${STARTUP_MS} ms` }), STARTUP_MS);
    function finish(result) {
      if (done) return;
      done = true;
      clearTimeout(timer);
      child.kill('SIGKILL');
      resolve(result);
    }
    child.stdout.on('data', (chunk) => {
      const before = out;
      out += chunk;
      if (!before.includes('ready\n') && out.includes('ready\n')) {
        clearTimeout(timer);
        timer = setTimeout(() => finish({ failure: `still running after ${LIMIT_MS} ms` }), LIMIT_MS);
      }
      const line = out.split('\n').find((l) => l.startsWith('{') && l.endsWith('}'));
      if (line) finish({ result: JSON.parse(line) });
    });
    child.stderr.on('data', (chunk) => { err += chunk; });
    child.on('close', () => finish({ failure: `exited without a result: ${err.trim().split('\n').slice(-3).join(' | ')}` }));
  });
}

test('the overview of a 400-invoice tenant takes a handful of round trips and under a second', async () => {
  const { failure, result } = await runWorkload();
  assert.strictEqual(failure, undefined, failure);
  assert.strictEqual(result.correct, true, `wrong rows for the 400-invoice tenant (got ${result.rows} rows)`);
  assert.ok(result.calls <= MAX_CALLS, `made ${result.calls} data-access calls; at most ${MAX_CALLS} allowed`);
  assert.ok(result.ms < LIMIT_MS, `took ${Math.round(result.ms)} ms`);
});
