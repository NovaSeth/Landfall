'use strict';
const { vatRate, vatAmount } = require('./tax.js');

// Totals of an invoice issued in one country. Each line is { netCents, category? } (category defaults to 'standard').
// VAT is computed per line and summed; byRate groups the VAT by percentage, as the invoice footer prints it.
function invoiceTotals(lines, country) {
  const totals = { netCents: 0, vatCents: 0, grossCents: 0, byRate: {} };
  for (const line of lines) {
    const category = line.category || 'standard';
    const rate = vatRate(country, category);
    const vat = vatAmount(line.netCents, country, category);
    totals.netCents += line.netCents;
    totals.vatCents += vat;
    totals.byRate[rate] = (totals.byRate[rate] || 0) + vat;
  }
  totals.grossCents = totals.netCents + totals.vatCents;
  return totals;
}

module.exports = { invoiceTotals };
