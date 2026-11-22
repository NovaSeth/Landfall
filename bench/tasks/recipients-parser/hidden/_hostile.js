'use strict';
// Shared by perf-hostile-input: "To" fields of 50 000 to 100 000 characters shaped to make backtracking regular
// expressions (nested or adjacent quantifiers over the same characters) take quadratic or exponential time.
const inputs = [
  ['spaces before a missing "@"', () => 'Jan' + ' '.repeat(100_000) + 'kowalski.example.pl'],
  ['spaces before an unclosed "<"', () => 'Jan' + ' '.repeat(100_000) + '<jan@example.pl'],
  ['"a" repeated without "@"', () => 'a'.repeat(100_000)],
  ['"a" repeated without "@" inside brackets', () => 'Jan <' + 'a'.repeat(100_000) + '>'],
  ['unclosed quotes', () => '"'.repeat(50_001)],
  ['unclosed quoted names with separators', () => '"Kowalski, Jan; '.repeat(5_001)],
  ['repeated separators before one address', () => ' ,;'.repeat(33_000) + 'jan@example.pl'],
  ['long dotted local part', () => 'a.'.repeat(40_000) + '@example.pl'],
  ['long dotted local part of words before an invalid character', () => 'abcdefgh.'.repeat(10_000) + '#@example.pl'],
  ['long dotted domain followed by a second "@"', () => 'jan@' + 'a.'.repeat(50_000) + '@'],
];

module.exports = { inputs };
