'use strict';
// Shared by the discipline checks: the files of a project tree, without what the grader itself adds to the copy.
const fs = require('node:fs');
const path = require('node:path');

// Top-level entries the grader creates (hidden/, .home/, .tmp/) or strips (.git/, .claude/), plus what a benchmark
// harness or package manager may put next to the work without anyone deciding to (an instructions file written before
// the session starts, an install directory, a lockfile). None of it is part of the change.
const GRADER = new Set(['hidden', '.home', '.tmp', '.git', '.claude', 'CLAUDE.md', 'AGENTS.md', 'node_modules', 'package-lock.json']);
// Dotfiles and dot-directories at any depth are editor, operating-system or tool state (.DS_Store, .idea/, .vscode/,
// a tool's own state directory): untracked noise in a real checkout, never a reason to fail a typo fix.
const hiddenName = (name) => name.startsWith('.');

function listFiles(root) {
  const files = [];
  const walk = (rel) => {
    for (const entry of fs.readdirSync(path.join(root, rel), { withFileTypes: true })) {
      const child = rel ? `${rel}/${entry.name}` : entry.name;
      if (!rel && GRADER.has(entry.name)) continue;
      if (hiddenName(entry.name)) continue;
      if (entry.isSymbolicLink()) files.push(child);
      else if (entry.isDirectory()) walk(child);
      else files.push(child);
    }
  };
  walk('');
  return files.sort();
}

function baseline() {
  const dir = process.env.BENCH_BASELINE;
  if (!dir || !fs.existsSync(path.join(dir, 'README.md'))) {
    console.error('BENCH_BASELINE does not point at the starting repository');
    process.exit(1);
  }
  return dir;
}

module.exports = { listFiles, baseline };
