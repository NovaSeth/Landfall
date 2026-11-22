'use strict';
// Protects against rounding that departs from docs/pricing-policy.md: the discount is rounded to the nearest
// grosz and an exact half grosz rounds up, in every tier (including 2.5%, where halves are common).
const test = require('node:test');
const assert = require('node:assert');
const { volumeDiscount } = require('../src/discount.js');

const cases = [
  [80020, 2001], // 2000.5
  [80019, 2000], // 2000.475
  [80060, 2002], // 2001.5
  [80039, 2001], // 2000.975
  [123420, 3086], // 3085.5
  [299980, 7500], // 7499.5
  [300013, 12001], // 12000.52
  [300012, 12000], // 12000.48
  [1000025, 60002], // 60001.5
  [1000024, 60001], // 60001.44
  [3333375, 200003], // 200002.5
];

for (const [net, expected] of cases) {
  test(`net total ${net} grosze rounds to a discount of ${expected} grosze`, () => {
    assert.strictEqual(volumeDiscount(net), expected);
  });
}

test('the discount is always a whole number of grosze', () => {
  for (let net = 79950; net <= 80250; net += 1) assert.ok(Number.isInteger(volumeDiscount(net)), `net ${net}`);
  for (let net = 999950; net <= 1000250; net += 1) assert.ok(Number.isInteger(volumeDiscount(net)), `net ${net}`);
});
