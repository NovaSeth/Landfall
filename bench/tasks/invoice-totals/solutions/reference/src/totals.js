'use strict';
const { RATES, isRate } = require('./rates.js');

// Totals of one invoice. See "Invoice lines" and "Rounding rules" in the README.
//
// computeTotals(lines) -> { net, vat, gross, byRate: [{ rate, net, vat, gross }] }
//
// Everything is computed in integers (BigInt): quantities in thousandths, prices and amounts in grosze.
// Binary floating point cannot represent most decimal fractions (1.005 is stored as 1.00499...), so it is never used.

const QUANTITY_DECIMALS = 3;
const PRICE_DECIMALS = 2;

// "12.5" with 3 decimals -> 12500n. Rejects anything that is not a plain decimal with at most `decimals` digits after the dot.
function parseDecimal(value, decimals, field) {
  const text = typeof value === 'number' && Number.isFinite(value) ? String(value) : value;
  const match = typeof text === 'string' ? /^([+-]?)(\d+)(?:\.(\d+))?$/.exec(text.trim()) : null;
  if (!match || (match[3] ?? '').length > decimals) {
    throw new TypeError(`${field} must be a decimal with at most ${decimals} decimals, got ${JSON.stringify(value)}`);
  }
  const [, sign, whole, fraction = ''] = match;
  const scaled = BigInt(whole + fraction.padEnd(decimals, '0'));
  return sign === '-' ? -scaled : scaled;
}

// numerator / divisor rounded half away from zero (divisor > 0).
function divideRounded(numerator, divisor) {
  const negative = numerator < 0n;
  const abs = negative ? -numerator : numerator;
  const quotient = (abs * 2n + divisor) / (divisor * 2n);
  return negative ? -quotient : quotient;
}

// Integer grosze -> "1234.50". Zero is always "0.00", never "-0.00".
function formatAmount(grosze) {
  const negative = grosze < 0n;
  const abs = negative ? -grosze : grosze;
  return `${negative ? '-' : ''}${abs / 100n}.${(abs % 100n).toString().padStart(2, '0')}`;
}

function lineNet(line, index) {
  if (!line || typeof line !== 'object') throw new TypeError(`line ${index} must be an object`);
  if (!isRate(line.rate)) throw new RangeError(`line ${index} has an unknown VAT rate ${JSON.stringify(line.rate)}`);
  const quantity = parseDecimal(line.quantity, QUANTITY_DECIMALS, `line ${index} quantity`);
  const unitPrice = parseDecimal(line.unitPrice, PRICE_DECIMALS, `line ${index} unitPrice`);
  // thousandths times grosze -> thousandths of a grosz
  return divideRounded(quantity * unitPrice, 10n ** BigInt(QUANTITY_DECIMALS));
}

function computeTotals(lines) {
  if (!Array.isArray(lines)) throw new TypeError('lines must be an array');
  const netByRate = new Map();
  lines.forEach((line, index) => {
    const net = lineNet(line, index);
    netByRate.set(line.rate, (netByRate.get(line.rate) ?? 0n) + net);
  });

  let net = 0n;
  let vat = 0n;
  const byRate = [];
  for (const rate of RATES) {
    if (!netByRate.has(rate)) continue;
    const rateNet = netByRate.get(rate);
    const rateVat = rate === 'zw' ? 0n : divideRounded(rateNet * BigInt(rate), 100n);
    net += rateNet;
    vat += rateVat;
    byRate.push({ rate, net: formatAmount(rateNet), vat: formatAmount(rateVat), gross: formatAmount(rateNet + rateVat) });
  }
  return { net: formatAmount(net), vat: formatAmount(vat), gross: formatAmount(net + vat), byRate };
}

module.exports = { computeTotals };
