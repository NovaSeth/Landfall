'use strict';
// Protects against a refactor that "tidies" behaviour on the way: for hand-picked edge inputs (Polish names in the
// name sort, halfway rounding of negative averages, per-line discount rounding, minTotal before top, top 0, ties under
// the total sort, unknown options) the text must be identical to what the original buildReport produced.
const test = require('node:test');
const assert = require('node:assert');
const { buildReport } = require('../src/report.js');
const { EDGES, compare } = require('./_cases.js');

test('edge inputs produce exactly the original text', () => {
  const problems = compare(buildReport, EDGES, 5);
  assert.deepStrictEqual(problems, [], `output differs from the original:\n${problems.join('\n')}`);
});
