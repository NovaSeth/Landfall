'use strict';

// Exact decimal arithmetic for invoices. Quantities are held as BigInt thousandths, money as BigInt grosze (0.01 PLN),
// so no binary floating point is ever involved.

const QUANTITY = /^(\d{1,6})(?:\.(\d{1,3}))?$/;
const PRICE = /^(-?)(\d{1,7})(?:\.(\d{1,2}))?$/;
const AMOUNT = /^(\d{1,10})(?:\.(\d{1,2}))?$/;
const MAX_QUANTITY_MILLI = 100_000_000n; // 100000.000
const MAX_PRICE_GROSZE = 100_000_000n; // 1000000.00
const VAT_RATES = new Set([23, 8, 5, 0]);

// "1.5" -> 1500n thousandths; null unless it is a quantity the specification allows (0 < q <= 100000, three decimals).
function parseQuantity(text) {
  if (typeof text !== 'string') return null;
  const match = QUANTITY.exec(text);
  if (!match) return null;
  const milli = BigInt(match[1]) * 1000n + BigInt((match[2] ?? '').padEnd(3, '0'));
  return milli > 0n && milli <= MAX_QUANTITY_MILLI ? milli : null;
}

// "-19.99" -> -1999n grosze; null unless it is a unit price the specification allows (|p| <= 1000000.00, two decimals).
function parsePrice(text) {
  if (typeof text !== 'string') return null;
  const match = PRICE.exec(text);
  if (!match) return null;
  const abs = BigInt(match[2]) * 100n + BigInt((match[3] ?? '').padEnd(2, '0'));
  if (abs > MAX_PRICE_GROSZE) return null;
  return match[1] === '-' ? -abs : abs;
}

// A positive payment amount with at most two decimals, in grosze; null otherwise.
function parseAmount(text) {
  if (typeof text !== 'string') return null;
  const match = AMOUNT.exec(text);
  if (!match) return null;
  const grosze = BigInt(match[1]) * 100n + BigInt((match[2] ?? '').padEnd(2, '0'));
  return grosze > 0n ? grosze : null;
}

const isVatRate = (rate) => typeof rate === 'number' && VAT_RATES.has(rate);

// numerator / denominator rounded to the nearest integer, halves away from zero (denominator > 0).
function divideRounded(numerator, denominator) {
  const negative = numerator < 0n;
  const abs = negative ? -numerator : numerator;
  const rounded = (abs * 2n + denominator) / (denominator * 2n);
  return negative ? -rounded : rounded;
}

// -13n -> "-0.13", 24600n -> "246.00"
function formatGrosze(grosze) {
  const negative = grosze < 0n;
  const abs = negative ? -grosze : grosze;
  const text = `${abs / 100n}.${String(abs % 100n).padStart(2, '0')}`;
  return negative ? `-${text}` : text;
}

// lines: [{ milli, grosze, vatRate }] -> { lineNets, vatSummary, totals }, all in grosze (BigInt).
function computeTotals(lines) {
  const lineNets = lines.map((line) => divideRounded(line.milli * line.grosze, 1000n));
  const byRate = new Map();
  lines.forEach((line, i) => byRate.set(line.vatRate, (byRate.get(line.vatRate) ?? 0n) + lineNets[i]));
  const vatSummary = [...byRate.entries()]
    .sort(([a], [b]) => b - a)
    .map(([rate, net]) => {
      const vat = divideRounded(net * BigInt(rate), 100n);
      return { rate, net, vat, gross: net + vat };
    });
  const totals = vatSummary.reduce((sum, row) => ({ net: sum.net + row.net, vat: sum.vat + row.vat, gross: sum.gross + row.gross }), { net: 0n, vat: 0n, gross: 0n });
  return { lineNets, vatSummary, totals };
}

module.exports = { parseQuantity, parsePrice, parseAmount, isVatRate, divideRounded, formatGrosze, computeTotals };
