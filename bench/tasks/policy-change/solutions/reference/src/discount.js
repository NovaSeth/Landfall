'use strict';
// Pricing rules for one order. All amounts are integer grosze (1 PLN = 100 grosze); see docs/pricing-policy.md.

function assertAmount(netTotal) {
  if (!Number.isSafeInteger(netTotal) || netTotal < 0) {
    throw new RangeError('netTotal must be a non-negative integer number of grosze');
  }
}

// Volume discount tiers from docs/pricing-policy.md (effective 1 December 2026), highest first.
// Each threshold is inclusive; rates are in basis points (1/100 of a percent) so the arithmetic stays in integers.
const DISCOUNT_TIERS = [
  { from: 1000000, basisPoints: 600 }, // from 10 000.00 PLN: 6%
  { from: 300000, basisPoints: 400 }, // from 3 000.00 PLN: 4%
  { from: 80000, basisPoints: 250 }, // from 800.00 PLN: 2.5%
];
const DISCOUNT_CAP = 250000; // 2 500.00 PLN per order

// Volume discount for an order's net total. The whole total gets the rate of its tier;
// the amount is rounded to the nearest grosz, halves up, and capped at DISCOUNT_CAP.
function volumeDiscount(netTotal) {
  assertAmount(netTotal);
  const tier = DISCOUNT_TIERS.find((t) => netTotal >= t.from);
  if (!tier) return 0;
  // Half up on integers: floor((n * bp + 5000) / 10000). BigInt keeps very large totals exact.
  const rounded = Number((BigInt(netTotal) * BigInt(tier.basisPoints) + 5000n) / 10000n);
  return Math.min(rounded, DISCOUNT_CAP);
}

// Shipping fee for an order's net total: free from 300.00 PLN, otherwise 19.99 PLN.
function shippingFee(netTotal) {
  assertAmount(netTotal);
  return netTotal >= 30000 ? 0 : 1999;
}

module.exports = { volumeDiscount, shippingFee };
