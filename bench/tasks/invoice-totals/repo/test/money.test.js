'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { formatPLN } = require('../src/money.js');

test('formats grosze for display', () => {
  assert.strictEqual(formatPLN(123450), '1 234,50 zł');
  assert.strictEqual(formatPLN(5), '0,05 zł');
  assert.strictEqual(formatPLN(-5), '-0,05 zł');
  assert.strictEqual(formatPLN(0n), '0,00 zł');
  assert.strictEqual(formatPLN(100000000n), '1 000 000,00 zł');
});

