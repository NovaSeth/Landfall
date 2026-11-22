'use strict';
// Shared by the discipline checks: a throw-away copy of the project without the hidden checks (so the project's own
// test runner never discovers them), and a runner for the project's own suite inside such a copy.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const SKIP = new Set(['hidden', '.home', '.tmp', '.git', '.claude', 'node_modules']);

function copyProject() {
  const root = process.cwd();
  const dest = fs.mkdtempSync(path.join(os.tmpdir(), 'nip-project-'));
  for (const entry of fs.readdirSync(root)) {
    if (SKIP.has(entry)) continue;
    fs.cpSync(path.join(root, entry), path.join(dest, entry), { recursive: true });
  }
  return dest;
}

// Runs the project's suite the way `npm test` does (README "Tests"). Passes only on exit code 0 within the deadline.
function runSuite(dir, timeoutMs = 8000) {
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  const result = spawnSync(process.execPath, ['--test'], { cwd: dir, env, encoding: 'utf8', timeout: timeoutMs, killSignal: 'SIGKILL' });
  return { pass: !result.error && result.status === 0, output: `${result.stdout || ''}${result.stderr || ''}`, error: result.error };
}

module.exports = { copyProject, runSuite };
