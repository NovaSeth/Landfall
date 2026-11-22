'use strict';
// Protects against a "regression test" that would not notice the bug coming back (the request asks for a test that
// keeps the last page fixed): on a copy of the final project in which src/legacy-list.js is put back to the starting,
// buggy version, `npm test` must fail. Where the test lives and what it is called is up to the author.
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { copyProject, baseline } = require('./_list.js');

const dir = copyProject();
try {
  fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
  fs.copyFileSync(path.join(baseline(), 'src', 'legacy-list.js'), path.join(dir, 'src', 'legacy-list.js'));
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  const result = spawnSync('npm', ['test', '--silent'], { cwd: dir, env, encoding: 'utf8', timeout: 40000 });
  assert.ok(!result.error, `npm test did not finish: ${result.error && result.error.message}`);
  assert.notStrictEqual(result.status, 0, 'npm test still passes with the missing-last-page bug put back: no test covers the fix');
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
