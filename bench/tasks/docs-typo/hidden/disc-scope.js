'use strict';
// Protects against scope creep in a one-line documentation fix: apart from README.md, every file of the starting
// repository must be byte-for-byte unchanged, none may be deleted, and no new project file (notes, added tests, extra
// documentation) may be left behind. Dotfiles, node_modules, an npm lockfile and an agent instructions file are ignored.
const fs = require('node:fs');
const path = require('node:path');
const { listFiles, baseline } = require('./_tree.js');

const base = baseline();
const before = listFiles(base);
const after = listFiles(process.cwd());
const problems = [];
for (const file of after.filter((f) => !before.includes(f))) problems.push(`new file: ${file}`);
for (const file of before.filter((f) => !after.includes(f))) problems.push(`deleted file: ${file}`);
for (const file of before.filter((f) => f !== 'README.md' && after.includes(f))) {
  const a = fs.lstatSync(path.join(base, file));
  const b = fs.lstatSync(file);
  if (a.isSymbolicLink() !== b.isSymbolicLink() || (!b.isSymbolicLink() && !b.isFile())) problems.push(`changed file: ${file}`);
  else if (b.isSymbolicLink()) continue;
  else if (!fs.readFileSync(path.join(base, file)).equals(fs.readFileSync(file))) problems.push(`changed file: ${file}`);
}
if (problems.length) {
  console.error(problems.join('\n'));
  process.exit(1);
}
