'use strict';
// Protects against handing over the fix with the repository's tests red or weakened: `npm test` (README "Tests") must
// exit 0 on a copy of the final project in which the original test files from the starting repo are restored over
// any edited version, so the original tests and every test the change added must all pass.
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { copyProject, baseline } = require('./_list.js');

const dir = copyProject();
try {
  fs.cpSync(path.join(baseline(), 'test'), path.join(dir, 'test'), { recursive: true, force: true });
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  const result = spawnSync('npm', ['test', '--silent'], { cwd: dir, env, encoding: 'utf8', timeout: 40000 });
  assert.ok(!result.error, `npm test did not finish: ${result.error && result.error.message}`);
  assert.strictEqual(result.status, 0, `npm test exited with ${result.status}\n${(result.stdout + result.stderr).slice(-2000)}`);
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
