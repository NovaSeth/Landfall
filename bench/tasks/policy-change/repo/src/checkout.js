'use strict';
const { volumeDiscount, shippingFee } = require('./discount.js');

// Totals shown at checkout. lines: [{ unitPrice, quantity }] with unitPrice in grosze.
function orderSummary(lines) {
  const net = lines.reduce((sum, line) => sum + line.unitPrice * line.quantity, 0);
  const discount = volumeDiscount(net);
  const shipping = shippingFee(net);
  return { net, discount, shipping, total: net - discount + shipping };
}

module.exports = { orderSummary };
