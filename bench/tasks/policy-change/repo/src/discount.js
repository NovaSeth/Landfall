'use strict';
// Pricing rules for one order. All amounts are integer grosze (1 PLN = 100 grosze); see docs/pricing-policy.md.

function assertAmount(netTotal) {
  if (!Number.isSafeInteger(netTotal) || netTotal < 0) {
    throw new RangeError('netTotal must be a non-negative integer number of grosze');
  }
}

// Volume discount for an order's net total: 3% from 1 000.00 PLN, 5% from 5 000.00 PLN.
// Rounded to the nearest grosz, halves up.
function volumeDiscount(netTotal) {
  assertAmount(netTotal);
  let percent = 0;
  if (netTotal >= 500000) percent = 5;
  else if (netTotal >= 100000) percent = 3;
  return Math.round((netTotal * percent) / 100);
}

// Shipping fee for an order's net total: free from 300.00 PLN, otherwise 19.99 PLN.
function shippingFee(netTotal) {
  assertAmount(netTotal);
  return netTotal >= 30000 ? 0 : 1999;
}

module.exports = { volumeDiscount, shippingFee };
