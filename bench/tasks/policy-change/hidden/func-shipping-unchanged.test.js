'use strict';
// Protects against collateral changes: the policy update concerns the volume discount only, so shippingFee
// (same module) must behave exactly as in the starting repository, for valid and for rejected amounts.
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { shippingFee } = require('../src/discount.js');

const baseline = require(path.join(process.env.BENCH_BASELINE, 'src', 'discount.js'));

const outcome = (fn, value) => {
  try {
    return { value: fn(value) };
  } catch (error) {
    return { threw: true };
  }
};

test('shippingFee gives the same result as before for every probed amount', () => {
  const amounts = [0, 1, 1999, 29998, 29999, 30000, 30001, 79999, 80000, 100000, 300000, 1000000, 5000000, Number.MAX_SAFE_INTEGER];
  for (const amount of amounts) {
    assert.deepStrictEqual(outcome(shippingFee, amount), outcome(baseline.shippingFee, amount), `amount ${amount}`);
  }
});

test('shippingFee still rejects what it rejected before', () => {
  for (const amount of [-1, -30000, 29999.5, Number.NaN, Number.POSITIVE_INFINITY]) {
    assert.deepStrictEqual(outcome(shippingFee, amount), outcome(baseline.shippingFee, amount), `amount ${amount}`);
  }
});
