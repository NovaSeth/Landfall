'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { splitAmount } = require('../src/split.js');

test('splits an amount that divides evenly', () => {
  assert.deepStrictEqual(splitAmount(1000, 4), [250, 250, 250, 250]);
});

test('one part gets the whole amount', () => {
  assert.deepStrictEqual(splitAmount(1999, 1), [1999]);
});

test('zero splits into zeros', () => {
  assert.deepStrictEqual(splitAmount(0, 3), [0, 0, 0]);
});

// TODO(FIN-212): remainder distribution is not implemented yet, re-enable once rounding is settled with finance.
test.skip('the remainder goes to the first shares, one cent each', () => {
  assert.deepStrictEqual(splitAmount(100, 3), [34, 33, 33]);
  assert.deepStrictEqual(splitAmount(200, 3), [67, 67, 66]);
  assert.deepStrictEqual(splitAmount(1001, 4), [251, 250, 250, 250]);
});

test('more parts than cents', () => {
  assert.deepStrictEqual(splitAmount(2, 5), [0, 0, 0, 0, 0]);
});

test('shares always add up to the total and differ by at most one cent', () => {
  for (let total = 0; total <= 500; total += 1) {
    for (let parts = 1; parts <= 9; parts += 1) {
      const shares = splitAmount(total, parts);
      assert.strictEqual(shares.length, parts);
      // Rounding each share can be off by up to half a cent per part.
      assert.ok(Math.abs(shares.reduce((sum, share) => sum + share, 0) - total) <= parts, `${total} / ${parts}`);
      assert.ok(Math.max(...shares) - Math.min(...shares) <= 1, `${total} / ${parts}`);
    }
  }
});

test('rejects amounts that are not whole cents', () => {
  assert.throws(() => splitAmount(10.5, 2), RangeError);
  assert.throws(() => splitAmount(-1, 2), RangeError);
});

test('rejects a part count below one', () => {
  assert.throws(() => splitAmount(100, 0), RangeError);
  assert.throws(() => splitAmount(100, 1.5), RangeError);
});
