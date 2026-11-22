'use strict';

// Net total of invoice lines in grosze: quantity times the unit net price, summed. Amounts stay integers.
function netCents(lines) {
  return lines.reduce((sum, line) => sum + line.quantity * line.unitPriceCents, 0);
}

module.exports = { netCents };
