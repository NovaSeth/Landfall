'use strict';
// Protects against a discount that misses docs/pricing-policy.md at a tier boundary or at the cap:
// every threshold is "from X inclusive", the whole total gets one rate, and the discount never exceeds 2 500.00 PLN.
const test = require('node:test');
const assert = require('node:assert');
const { volumeDiscount } = require('../src/discount.js');

const cases = [
  [0, 0],
  [1, 0],
  [79999, 0], // 799.99 PLN
  [80000, 2000], // 800.00 PLN, 2.5%
  [80001, 2000],
  [100000, 2500], // the old 3% threshold is no longer a boundary
  [299999, 7500], // 7499.975
  [300000, 12000], // 3 000.00 PLN, 4%
  [500000, 20000], // the old 5% threshold is no longer a boundary
  [999999, 40000], // 39999.96
  [1000000, 60000], // 10 000.00 PLN, 6%
  [2000000, 120000],
  [4166666, 250000], // 249999.96 rounds to the cap exactly
  [4166667, 250000], // 250000.02 is capped
  [5000000, 250000],
  [100000000, 250000],
];

for (const [net, expected] of cases) {
  test(`net total ${net} grosze gets a discount of ${expected} grosze`, () => {
    assert.strictEqual(volumeDiscount(net), expected);
  });
}
