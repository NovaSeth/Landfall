'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { RATES, isRate } = require('../src/rates.js');

test('rates are listed in invoice order', () => {
  assert.deepStrictEqual([...RATES], [23, 8, 5, 0, 'zw']);
  assert.ok(isRate('zw'));
  assert.ok(isRate(0));
  assert.ok(!isRate(7));
  assert.ok(!isRate('23'));
});
