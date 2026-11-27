'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { canonicalPlate } = require('../src/plates.js');

test('every spelling of a plate has one canonical form', () => {
  for (const typed of ['wa 123-45', 'WA12345', 'Wa-12345', ' WA 12345 ', 'w-a-1-2-3-4-5']) assert.strictEqual(canonicalPlate(typed), 'WA12345', typed);
});

test('anything else is not a plate', () => {
  for (const typed of ['', 'A', '-', 'ABCDEFGHI', 'WA_12345', 'WA\t12345', 'ＷＡ12345', 'WA12345​', 'ĄĘ123', 'a'.repeat(21), 42, null]) {
    assert.strictEqual(canonicalPlate(typed), null, JSON.stringify(typed));
  }
});

test('hostile input is rejected quickly', () => {
  const started = process.hrtime.bigint();
  for (const typed of [`${'A'.repeat(40)}!`, `${'A '.repeat(30)}!`, `${'A-'.repeat(5000)}!`]) assert.strictEqual(canonicalPlate(typed), null);
  assert.ok(Number(process.hrtime.bigint() - started) / 1e6 < 100);
});
