'use strict';
// Protects against a typo fix that misses an occurrence or breaks the sentences it touches: README.md must no longer
// contain the misspelling "recieved" (in any letter case) and both sentences that held it must now read "received".
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');

const flat = (text) => text.replace(/\s+/g, ' ').toLowerCase();

test('README.md has no "recieved" left', () => {
  const readme = fs.readFileSync('README.md', 'utf8');
  assert.doesNotMatch(readme, /recieved/i);
});

test('both sentences now say "received"', () => {
  const readme = flat(fs.readFileSync('README.md', 'utf8'));
  assert.ok(readme.includes('line by line as it is received'), 'the sentence about reading input line by line');
  assert.ok(readme.includes('no input has been received'), 'the sentence about empty input');
});
