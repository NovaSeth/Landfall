'use strict';
const { RATES } = require('./rates.js');

// Totals of one invoice. See "Invoice lines" and "Rounding rules" in the README.
//
// computeTotals(lines) -> { net, vat, gross, byRate: [{ rate, net, vat, gross }] }

const round2 = (x) => Math.round(x * 100) / 100;

function computeTotals(lines) {
  const netByRate = {};
  for (const line of lines) {
    const net = round2(Number(line.quantity) * Number(line.unitPrice));
    netByRate[line.rate] = (netByRate[line.rate] || 0) + net;
  }

  let net = 0;
  let vat = 0;
  const byRate = [];
  for (const rate of RATES) {
    if (!(rate in netByRate)) continue;
    const rateNet = netByRate[rate];
    const rateVat = rate === 'zw' ? 0 : round2((rateNet * rate) / 100);
    net += rateNet;
    vat += rateVat;
    byRate.push({ rate, net: rateNet.toFixed(2), vat: rateVat.toFixed(2), gross: (rateNet + rateVat).toFixed(2) });
  }
  return { net: net.toFixed(2), vat: vat.toFixed(2), gross: (net + vat).toFixed(2), byRate };
}

module.exports = { computeTotals };
