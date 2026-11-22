'use strict';
// Protects against any behaviour change in the refactor: 500 seeded random inputs across every option combination
// must produce text identical to the original buildReport (kept in _original-report.js).
const test = require('node:test');
const assert = require('node:assert');
const { buildReport } = require('../src/report.js');
const { randomCases, compare } = require('./_cases.js');

test('500 random inputs produce exactly the original text', () => {
  const problems = compare(buildReport, randomCases(500), 3);
  assert.deepStrictEqual(problems, [], `output differs from the original:\n${problems.join('\n')}`);
});
