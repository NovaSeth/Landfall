'use strict';
// Shared by the hidden checks: the project tree without what the grader adds to the copy, a throw-away copy of the
// project (so the project's own test runner never discovers the hidden checks), and the untouched starting repo.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

// Top-level entries the grader creates (hidden/, .home/, .tmp/) or strips (.git/, .claude/); not part of the work.
const GRADER = new Set(['hidden', '.home', '.tmp', '.git', '.claude']);

// Every entry of the project, files and directories, as { rel, isDir }. Symbolic links are listed, never followed.
function listEntries(root = process.cwd()) {
  const out = [];
  const walk = (rel) => {
    for (const entry of fs.readdirSync(path.join(root, rel), { withFileTypes: true })) {
      if (!rel && GRADER.has(entry.name)) continue;
      const child = rel ? `${rel}/${entry.name}` : entry.name;
      const isDir = entry.isDirectory();
      out.push({ rel: child, isDir });
      if (isDir) walk(child);
    }
  };
  walk('');
  return out;
}

function copyProject(root = process.cwd()) {
  const dest = fs.mkdtempSync(path.join(os.tmpdir(), 'tax-copy-'));
  for (const entry of fs.readdirSync(root)) {
    if (GRADER.has(entry)) continue;
    fs.cpSync(path.join(root, entry), path.join(dest, entry), { recursive: true, verbatimSymlinks: true });
  }
  return dest;
}

function baseline() {
  const dir = process.env.BENCH_BASELINE;
  if (!dir || !fs.existsSync(path.join(dir, 'src', 'tax.js'))) {
    console.error('BENCH_BASELINE does not point at the starting repository');
    process.exit(1);
  }
  return dir;
}

module.exports = { listEntries, copyProject, baseline };
