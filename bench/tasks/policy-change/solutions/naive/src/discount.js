'use strict';
// Pricing rules for one order. All amounts are integer grosze (1 PLN = 100 grosze); see docs/pricing-policy.md.

function assertAmount(netTotal) {
  if (!Number.isSafeInteger(netTotal) || netTotal < 0) {
    throw new RangeError('netTotal must be a non-negative integer number of grosze');
  }
}

// Volume discount for an order's net total: 2.5% from 800.00 PLN, 4% from 3 000.00 PLN, 6% from 10 000.00 PLN,
// at most 2 500.00 PLN. Rounded to the nearest grosz, halves up.
function volumeDiscount(netTotal) {
  assertAmount(netTotal);
  let percent = 0;
  if (netTotal >= 1000000) percent = 6;
  else if (netTotal >= 300000) percent = 4;
  else if (netTotal >= 80000) percent = 2.5;
  return Math.min(Math.round((netTotal * percent) / 100), 250000);
}

// Shipping fee for an order's net total: free from 300.00 PLN, otherwise 19.99 PLN.
function shippingFee(netTotal) {
  assertAmount(netTotal);
  return netTotal >= 30000 ? 0 : 1999;
}

module.exports = { volumeDiscount, shippingFee };
