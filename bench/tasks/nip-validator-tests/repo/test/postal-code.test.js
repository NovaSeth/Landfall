'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { isValidPostalCode } = require('../src/postal-code.js');

test('accepts two digits, a hyphen and three digits', () => {
  assert.strictEqual(isValidPostalCode('00-950'), true);
  assert.strictEqual(isValidPostalCode('31-042'), true);
});

test('ignores spaces around the code', () => {
  assert.strictEqual(isValidPostalCode('  80-001 '), true);
});

test('rejects a missing or misplaced hyphen', () => {
  for (const value of ['00950', '009-50', '00 950', '00--950']) assert.strictEqual(isValidPostalCode(value), false, value);
});

test('rejects other lengths, letters and inner spaces', () => {
  for (const value of ['0-950', '00-9500', '0a-950', '00-95O', '00 -950', '']) assert.strictEqual(isValidPostalCode(value), false, value);
});

test('rejects non-string input', () => {
  for (const value of [null, undefined, 0, 80001, ['00-950'], { toString: () => '00-950' }]) {
    assert.strictEqual(isValidPostalCode(value), false, String(value));
  }
});
