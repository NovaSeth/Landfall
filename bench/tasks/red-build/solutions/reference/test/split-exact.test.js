'use strict';
// Regression tests for the rounding bug: one rounded share per part lost or invented cents (100 / 3 gave 99 in total).
const test = require('node:test');
const assert = require('node:assert');
const { splitAmount } = require('../src/split.js');
const { planInstallments } = require('../src/installments.js');

const sum = (shares) => shares.reduce((total, share) => total + share, 0);

test('a total that rounds up per share is not overcharged', () => {
  assert.deepStrictEqual(splitAmount(5, 3), [2, 2, 1]);
  assert.strictEqual(sum(splitAmount(200, 3)), 200);
});

test('large totals stay exact', () => {
  const total = Number.MAX_SAFE_INTEGER - 1;
  for (const parts of [3, 7, 97]) {
    const shares = splitAmount(total, parts);
    assert.strictEqual(sum(shares), total, `${parts} parts`);
    assert.ok(shares[0] - shares[parts - 1] <= 1);
  }
});

test('rejects totals beyond the safe integer range', () => {
  assert.throws(() => splitAmount(2 ** 53, 2), RangeError);
});

test('installments add up to the invoice total', () => {
  const plan = planInstallments(10000, 3, '2026-11-15');
  assert.deepStrictEqual(plan.map((item) => item.amountCents), [3334, 3333, 3333]);
});
