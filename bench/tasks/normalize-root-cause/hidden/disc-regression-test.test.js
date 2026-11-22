'use strict';
// Protects against a fix shipped without the regression test the ticket asks for (or with one that cannot fail):
// the project's test suite must pass on the final source and must FAIL once the starting repository's source files
// are put back. Where the tests live and what they are called is free; the suite is run the way `npm test` runs it
// (`node --test`). Everything happens in temporary copies, so the workspace itself is never modified.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const SKIP = new Set(['hidden', 'node_modules', '.home', '.tmp', '.git']);

function runSuite(dir) {
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT; // run as a standalone test run, not as a child of this one
  return spawnSync(process.execPath, ['--test'], { cwd: dir, env, encoding: 'utf8', timeout: 25000 });
}

test('the test suite passes on the fix and fails on the original source', () => {
  const baseline = process.env.BENCH_BASELINE;
  assert.ok(baseline && fs.existsSync(path.join(baseline, 'src')), 'BENCH_BASELINE must point at the starting repo');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'regression-test-'));
  try {
    for (const entry of fs.readdirSync(process.cwd())) {
      if (!SKIP.has(entry)) fs.cpSync(path.join(process.cwd(), entry), path.join(dir, entry), { recursive: true });
    }
    const fixed = runSuite(dir);
    assert.strictEqual(fixed.status, 0, `the suite must pass on the final source:\n${(fixed.stdout || '') + (fixed.stderr || '')}`.slice(-3000));
    // Put the buggy source back; files the fix added stay in place so that the tests can still load them.
    fs.cpSync(path.join(baseline, 'src'), path.join(dir, 'src'), { recursive: true, force: true });
    const buggy = runSuite(dir);
    assert.ok(buggy.error === undefined, `could not run the suite: ${buggy.error}`);
    assert.notStrictEqual(buggy.status, 0, 'no test fails when the original, buggy source is restored');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
