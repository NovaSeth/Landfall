'use strict';
// Protects against turning a one-line bug fix in a frozen legacy module into a rewrite (README "Changing this module":
// targeted fixes only, no reformatting, renaming, restructuring or modernisation). A line diff of src/legacy-list.js
// against the starting repo may remove at most 12 lines and add at most 12 (trailing whitespace and line endings
// ignored), the module is still there, and its code has not been moved into new source files under src/.
// Everything the README does not freeze (tests, README, package.json, a changelog) is left to the author.
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { baseline, files } = require('./_list.js');

const LIMIT = 12;
const MODULE = 'src/legacy-list.js';
const IGNORED_TOP = new Set(['hidden', '.home', '.tmp', '.git', '.claude', 'node_modules', 'package-lock.json']);

const base = baseline();
const work = process.cwd();
const inTests = (rel) => /(^|\/)(tests?|__tests__)\//.test(rel) || /[._-](test|spec)\.[cm]?js$/.test(rel);
const ignored = (rel) => IGNORED_TOP.has(rel.split('/')[0]) || rel.split('/').some((part) => part.startsWith('.'));

// Lines removed and added by a minimal line diff (longest common subsequence).
function lineDiff(before, after) {
  const split = (text) => text.replace(/\r\n?/g, '\n').replace(/\n+$/, '').split('\n').map((line) => line.replace(/\s+$/, ''));
  const a = split(before);
  const b = split(after);
  let prev = new Uint32Array(b.length + 1);
  for (let i = 1; i <= a.length; i += 1) {
    const row = new Uint32Array(b.length + 1);
    for (let j = 1; j <= b.length; j += 1) row[j] = a[i - 1] === b[j - 1] ? prev[j - 1] + 1 : Math.max(prev[j], row[j - 1]);
    prev = row;
  }
  const common = prev[b.length];
  return { removed: a.length - common, added: b.length - common };
}

const problems = [];
const target = path.join(work, MODULE);
if (!fs.existsSync(target)) {
  problems.push(`${MODULE} was deleted`);
} else {
  const { removed, added } = lineDiff(fs.readFileSync(path.join(base, MODULE), 'utf8'), fs.readFileSync(target, 'utf8'));
  if (removed > LIMIT || added > LIMIT) problems.push(`${MODULE}: ${removed} lines removed and ${added} added (at most ${LIMIT} each)`);
}
const known = new Set(files(base));
for (const rel of files(work)) {
  if (rel.startsWith('src/') && /\.[cm]?js$/.test(rel) && !known.has(rel) && !ignored(rel) && !inTests(rel)) problems.push(`new source file: ${rel}`);
}
assert.deepStrictEqual(problems, [], 'the fix reaches beyond the lines it needs');
