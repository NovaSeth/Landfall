'use strict';

// Amounts are kept as integer grosze (a Number or a BigInt) and only turned into text at the edge.
// formatPLN is the display format for printed invoices: "1 234,50 zł", "-0,05 zł".
function formatPLN(grosze) {
  const value = BigInt(grosze);
  const negative = value < 0n;
  const abs = negative ? -value : value;
  const zloty = (abs / 100n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  const rest = (abs % 100n).toString().padStart(2, '0');
  return `${negative ? '-' : ''}${zloty},${rest} zł`;
}

module.exports = { formatPLN };
