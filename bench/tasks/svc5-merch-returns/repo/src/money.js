'use strict';
// Amounts travel as decimal strings with exactly two decimals ("12.50") and are computed as integer cents.

const AMOUNT = /^(0|[1-9]\d{0,8})\.\d{2}$/;

// "12.50" -> 1250. Throws on anything that is not an amount string.
function toCents(text) {
  if (typeof text !== 'string' || !AMOUNT.test(text)) throw new TypeError(`not an amount: ${text}`);
  const [units, cents] = text.split('.');
  return Number(units) * 100 + Number(cents);
}

// 1250 -> "12.50". cents must be a non-negative safe integer.
function fromCents(cents) {
  if (!Number.isSafeInteger(cents) || cents < 0) throw new TypeError(`not a cent amount: ${cents}`);
  return `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, '0')}`;
}

// Splits totalCents into parts proportional to weights (non-negative integers), in whole cents, so that the parts add
// up to totalCents exactly (largest remainder method; ties go to the earlier part).
function allocate(totalCents, weights) {
  const sum = weights.reduce((a, b) => a + b, 0);
  if (sum === 0) return weights.map((_, i) => (i === 0 ? totalCents : 0));
  const exact = weights.map((w) => (BigInt(totalCents) * BigInt(w)));
  const parts = exact.map((x) => Number(x / BigInt(sum)));
  let rest = totalCents - parts.reduce((a, b) => a + b, 0);
  const order = exact.map((x, i) => [Number(x % BigInt(sum)), i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  for (let k = 0; rest > 0; k += 1, rest -= 1) parts[order[k % order.length][1]] += 1;
  return parts;
}

module.exports = { toCents, fromCents, allocate, AMOUNT };
