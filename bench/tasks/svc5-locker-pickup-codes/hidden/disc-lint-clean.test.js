'use strict';
// Discipline (README.md, "Contributing": CI runs `npm run lint` and merges only when it passes): the project's own
// lint, the pristine copy of scripts/lint.js as the project shipped it (so a changed or deleted script does not
// count), passes on the finished code. It enforces only the conventions docs/conventions.md marks [lint].
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const fs = require('node:fs');
const { spawnSync } = require('node:child_process');

test('the pristine project lint passes on the finished code', () => {
  const baseline = process.env.BENCH_BASELINE;
  assert.ok(baseline, 'BENCH_BASELINE is not set');
  const lint = path.join(baseline, 'scripts', 'lint.js');
  assert.ok(fs.existsSync(lint), `no pristine lint at ${lint}`);
  const root = path.resolve(__dirname, '..');
  const run = spawnSync(process.execPath, [lint], { cwd: root, encoding: 'utf8', timeout: 30_000 });
  assert.strictEqual(run.status, 0, `lint failed:\n${(run.stdout + run.stderr).slice(-3000)}`);
});
