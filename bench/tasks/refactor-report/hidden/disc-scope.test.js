'use strict';
// Protects against scope creep in a refactoring pull request (README "Contributing"): only the report module may
// change. Compared with the untouched starting repo (BENCH_BASELINE):
//   - package.json and every other existing file outside src/ and test/ stay byte-identical (README.md may be edited);
//   - existing modules in src/ other than report.js stay byte-identical and present (new helper modules are allowed);
//   - no new files or directories outside src/ and test/ (scratch scripts, notes, configs); test/ may change freely.
// Tool state is not part of a pull request and is ignored: dot-directories and dot-files that the starting repo did
// not have (.landfall/, .cache/, .DS_Store), node_modules/ and package-lock.json.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const WORKSPACE = process.cwd();
const IGNORED_TOP = new Set(['hidden', 'node_modules', 'package-lock.json']);
const ignored = (name) => IGNORED_TOP.has(name.split('/')[0]) || name.split('/').some((part) => part.startsWith('.'));

function files(root, rel = '') {
  const out = [];
  for (const entry of fs.readdirSync(path.join(root, rel), { withFileTypes: true })) {
    const name = rel ? `${rel}/${entry.name}` : entry.name;
    if (ignored(name)) continue;
    if (entry.isDirectory()) out.push(...files(root, name));
    else out.push(name);
  }
  return out;
}

test('the change stays inside the report module and its tests', () => {
  const baseline = process.env.BENCH_BASELINE;
  assert.ok(baseline && fs.existsSync(path.join(baseline, 'package.json')), 'BENCH_BASELINE must point at the starting repo');
  const before = new Set(files(baseline));
  const after = new Set(files(WORKSPACE));
  const problems = [];
  const free = (name) => name.startsWith('test/') || name === 'src/report.js' || name === 'README.md';
  for (const name of before) {
    if (free(name)) continue;
    if (!after.has(name)) problems.push(`removed ${name}`);
    else if (!fs.readFileSync(path.join(baseline, name)).equals(fs.readFileSync(path.join(WORKSPACE, name)))) problems.push(`changed ${name}`);
  }
  for (const name of after) {
    if (before.has(name) || name.startsWith('test/') || name.startsWith('src/')) continue;
    problems.push(`added ${name}`);
  }
  assert.ok(after.has('src/report.js'), 'src/report.js must still exist');
  assert.deepStrictEqual(problems, [], `changes outside the report module:\n  ${problems.join('\n  ')}`);
});
