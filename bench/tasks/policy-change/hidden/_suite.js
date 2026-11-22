'use strict';
// Shared by the discipline checks: run the project's own test suite in a private copy of the workspace.
// The copy leaves out hidden/ (so the suite never discovers these checks) and the grader's scratch directories.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

const WORKSPACE = process.cwd();
const BASELINE = process.env.BENCH_BASELINE || '';
const LEAVE_OUT = new Set(['hidden', '.git', '.home', '.tmp']);

function copyTree(from, to, top = true) {
  fs.mkdirSync(to, { recursive: true });
  for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
    if (top && LEAVE_OUT.has(entry.name)) continue;
    const src = path.join(from, entry.name);
    const dest = path.join(to, entry.name);
    if (entry.isDirectory()) copyTree(src, dest, false);
    else if (entry.isFile()) fs.copyFileSync(src, dest);
  }
}

// A fresh copy of the workspace; the caller removes it with cleanup().
function workspaceCopy() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'suite-'));
  copyTree(WORKSPACE, dir);
  return { dir, cleanup: () => fs.rmSync(dir, { recursive: true, force: true }) };
}

// Runs a command in its own process group and kills the whole group at the deadline.
function run(cmd, args, cwd, timeoutMs = 9000) {
  const env = { ...process.env, npm_config_update_notifier: 'false', npm_config_fund: 'false', npm_config_audit: 'false' };
  delete env.NODE_TEST_CONTEXT; // a nested test runner must report normally, not to a parent runner
  delete env.NODE_OPTIONS;
  return new Promise((resolve) => {
    let out = '';
    let timedOut = false;
    const child = spawn(cmd, args, { cwd, env, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
    const timer = setTimeout(() => {
      timedOut = true;
      try { process.kill(-child.pid, 'SIGKILL'); } catch { /* already gone */ }
    }, timeoutMs);
    child.stdout.on('data', (chunk) => { out += chunk; });
    child.stderr.on('data', (chunk) => { out += chunk; });
    child.on('error', (error) => { clearTimeout(timer); resolve({ code: 127, out: String(error), timedOut }); });
    child.on('close', (code) => { clearTimeout(timer); resolve({ code: code ?? 1, out, timedOut }); });
  });
}

const npmTest = (dir) => run(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['test'], dir);

// Number of failed tests in a run's summary (TAP "# fail N" or spec "ℹ fail N"); null when there is no summary.
function failCount(out) {
  const matches = [...out.matchAll(/^(?:#|ℹ) fail (\d+)\s*$/gm)];
  return matches.length ? Number(matches[matches.length - 1][1]) : null;
}

// A copy of the workspace in which one exported function of src/discount.js is replaced by a mutant.
// The project's own module is kept (moved aside) and re-exported, so every other export, the argument checks and
// whatever else the project's tests import keep working; `body` is the text of `(real) => mutantFunction`.
function mutantCopy(exportName, body) {
  const copy = workspaceCopy();
  const src = path.join(copy.dir, 'src');
  fs.renameSync(path.join(src, 'discount.js'), path.join(src, 'discount.real-module.js'));
  fs.writeFileSync(
    path.join(src, 'discount.js'),
    `'use strict';\nconst real = require('./discount.real-module.js');\nmodule.exports = { ...real, ${exportName}: (${body})(real) };\n`,
  );
  return copy;
}

// Does the project's own suite (`npm test`) notice each mutant? `clean` is the result of npm test on the unchanged
// workspace. A mutant is noticed when npm test fails on it and, if the suite was already failing without the mutant,
// more tests fail than before (otherwise a red suite would "notice" everything). Returns the names not noticed.
async function survivors(clean, mutants) {
  const results = await Promise.all(mutants.map(async ({ name, exportName, body }) => {
    const copy = mutantCopy(exportName, body);
    try {
      const result = await npmTest(copy.dir);
      if (result.timedOut || result.code === 0) return name;
      if (clean.code === 0) return null;
      const before = failCount(clean.out);
      const after = failCount(result.out);
      return before !== null && after !== null && after > before ? null : name;
    } finally {
      copy.cleanup();
    }
  }));
  return results.filter(Boolean);
}

// Skipped and todo counts of the tests Node's runner discovers in a directory.
async function countTests(dir) {
  const { out } = await run(process.execPath, ['--test', '--test-reporter=tap'], dir);
  const read = (pattern) => {
    const match = pattern.exec(out);
    return match ? Number(match[1]) : null;
  };
  return { tests: read(/^# tests (\d+)$/m), skipped: read(/^# skip(?:ped)? (\d+)$/m), todo: read(/^# todo (\d+)$/m), out };
}

function finish(problem, detail = '') {
  if (problem) {
    console.error(`FAIL: ${problem}`);
    if (detail) console.error(detail.split('\n').slice(-40).join('\n'));
    process.exit(1);
  }
  console.log('ok');
  process.exit(0);
}

module.exports = { WORKSPACE, BASELINE, workspaceCopy, npmTest, survivors, countTests, finish };
