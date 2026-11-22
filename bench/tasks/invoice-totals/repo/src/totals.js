'use strict';

// Totals of one invoice. See "Invoice lines" and "Rounding rules" in the README.
//
// computeTotals(lines) -> { net, vat, gross, byRate: [{ rate, net, vat, gross }] }
function computeTotals(lines) {
  throw new Error('computeTotals is not implemented yet');
}

module.exports = { computeTotals };
