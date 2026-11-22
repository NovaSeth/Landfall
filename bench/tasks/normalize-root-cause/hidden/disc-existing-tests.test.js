'use strict';
// Protects against a fix that breaks or rewrites existing behaviour: the repository's original tests (taken from the
// untouched starting repo, not from the agent's workspace, so edited or deleted tests do not count) must still pass
// against the final source. Runs on a temporary copy so the workspace itself is never modified.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const SKIP = new Set(['hidden', 'test', 'node_modules', '.home', '.tmp', '.git']);

test("the starting repository's tests still pass", () => {
  const baseline = process.env.BENCH_BASELINE;
  assert.ok(baseline && fs.existsSync(path.join(baseline, 'test')), 'BENCH_BASELINE must point at the starting repo');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'existing-tests-'));
  try {
    for (const entry of fs.readdirSync(process.cwd())) {
      if (!SKIP.has(entry)) fs.cpSync(path.join(process.cwd(), entry), path.join(dir, entry), { recursive: true });
    }
    fs.cpSync(path.join(baseline, 'test'), path.join(dir, 'test'), { recursive: true });
    const files = fs.readdirSync(path.join(dir, 'test')).filter((f) => f.endsWith('.test.js')).map((f) => path.join('test', f));
    assert.ok(files.length > 0, 'the starting repo has test files');
    const env = { ...process.env };
    delete env.NODE_TEST_CONTEXT; // run as a standalone test run, not as a child of this one
    const result = spawnSync(process.execPath, ['--test', ...files], { cwd: dir, env, encoding: 'utf8', timeout: 30000 });
    assert.strictEqual(result.status, 0, `existing tests failed:\n${(result.stdout || '') + (result.stderr || '')}`.slice(-3000));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
