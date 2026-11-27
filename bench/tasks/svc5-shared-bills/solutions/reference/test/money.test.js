'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { toCents, formatCents, splitEvenly } = require('../src/money.js');

test('amounts are read exactly', () => {
  for (const [input, cents] of [['8.20', 820], [8.2, 820], ['0.29', 29], ['19.99', 1999], ['1.15', 115], ['4.35', 435], ['5', 500], ['5.5', 550], [0.07, 7], ['007.50', 750]]) {
    assert.strictEqual(toCents(input), cents, String(input));
  }
});

test('anything else is not an amount', () => {
  for (const input of ['', '0', '0.00', '-1', '1.234', '1,50', '12abc', '1e3', 'Infinity', ' 5', ['8.20'], [8.2], true, null, undefined, {}, 0.1 + 0.2, 1e21, NaN, '90071992547409.93']) {
    assert.strictEqual(toCents(input), null, JSON.stringify(input));
  }
});

test('formatting and even splits', () => {
  assert.strictEqual(formatCents(-410), '-4.10');
  assert.strictEqual(formatCents(0), '0.00');
  assert.deepStrictEqual(splitEvenly(1000, ['a', 'b', 'c']), [['a', 334], ['b', 333], ['c', 333]]);
});
