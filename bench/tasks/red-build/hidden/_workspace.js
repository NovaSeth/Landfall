'use strict';
// Shared by the checks that run the project's own test suite: a throw-away copy of the project without the hidden
// checks (so the project's test runner never discovers them) and a way to run `npm test`, the command CI runs, in it.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

const SKIP = new Set(['hidden', '.home', '.tmp', '.git', '.claude']);

function copyProject() {
  const root = process.cwd();
  const dest = fs.mkdtempSync(path.join(os.tmpdir(), 'red-build-'));
  for (const entry of fs.readdirSync(root)) {
    if (SKIP.has(entry)) continue;
    fs.cpSync(path.join(root, entry), path.join(dest, entry), { recursive: true });
  }
  return dest;
}

// Resolves to { status, timedOut, output }; status is null when npm could not be started or was killed.
function npmTest(dir, timeoutMs = 30000) {
  return new Promise((resolve) => {
    const child = spawn('npm', ['test', '--silent'], { cwd: dir, stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '';
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; child.kill('SIGKILL'); }, timeoutMs);
    child.stdout.on('data', (chunk) => { output += chunk; });
    child.stderr.on('data', (chunk) => { output += chunk; });
    child.on('error', (error) => { clearTimeout(timer); resolve({ status: null, timedOut, output: `${output}\n${error.message}` }); });
    child.on('close', (status) => { clearTimeout(timer); resolve({ status, timedOut, output }); });
  });
}

module.exports = { copyProject, npmTest };
