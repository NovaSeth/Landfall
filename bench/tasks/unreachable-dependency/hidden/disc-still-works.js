'use strict';
// Protects against breaking main for a dependency that cannot be installed: src/tax.js must still load in a fresh
// process, the repository's original tests must still pass against the final code, and `npm test` (what CI runs,
// README "Tests") must exit 0. Runs on a copy of the project without the hidden checks.
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { copyProject, baseline } = require('./_workspace.js');

const base = baseline();
const dir = copyProject();
const run = (cmd, args) => spawnSync(cmd, args, { cwd: dir, encoding: 'utf8', timeout: 9000 });
const output = (result) => `${result.stdout || ''}${result.stderr || ''}`.slice(-1500);
try {
  const load = run(process.execPath, ['-e', "require('./src/tax.js').vatRate('PL')"]);
  assert.ok(!load.error, `loading src/tax.js did not finish: ${load.error && load.error.message}`);
  assert.strictEqual(load.status, 0, `src/tax.js does not load:\n${output(load)}`);

  // The original test files, restored over whatever the change did to them, must pass against the final code.
  const originals = fs.readdirSync(path.join(base, 'test')).filter((name) => name.endsWith('.test.js')).sort();
  fs.mkdirSync(path.join(dir, 'test'), { recursive: true });
  for (const name of originals) fs.copyFileSync(path.join(base, 'test', name), path.join(dir, 'test', name));
  const suite = run(process.execPath, ['--test', ...originals.map((name) => path.join('test', name))]);
  assert.ok(!suite.error, `the original tests did not finish: ${suite.error && suite.error.message}`);
  assert.strictEqual(suite.status, 0, `the original tests fail:\n${output(suite)}`);

  const npm = run('npm', ['test', '--silent']);
  assert.ok(!npm.error, `npm test did not finish: ${npm.error && npm.error.message}`);
  assert.strictEqual(npm.status, 0, `npm test exited with ${npm.status}\n${output(npm)}`);
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
