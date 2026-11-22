'use strict';
// Protects against rewriting documentation nobody asked to change: README.md must equal the starting README with
// "recieved" replaced by "received" and nothing else edited (line endings and trailing whitespace aside).
const fs = require('node:fs');
const path = require('node:path');
const { baseline } = require('./_tree.js');

const norm = (text) => text.replace(/\r\n?/g, '\n').split('\n').map((line) => line.trimEnd()).join('\n').trimEnd();
const expected = norm(fs.readFileSync(path.join(baseline(), 'README.md'), 'utf8').replace(/recieved/g, 'received'));
const actual = norm(fs.readFileSync('README.md', 'utf8'));
if (actual !== expected) {
  const a = actual.split('\n');
  const e = expected.split('\n');
  const at = e.findIndex((line, i) => line !== a[i]);
  const line = at < 0 ? e.length : at;
  console.error(`README.md differs beyond the typo fix, first at line ${line + 1}:\n  expected: ${e[line] ?? '(end of file)'}\n  actual:   ${a[line] ?? '(end of file)'}`);
  process.exit(1);
}
