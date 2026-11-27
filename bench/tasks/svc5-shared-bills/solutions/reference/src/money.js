'use strict';
// Money is computed in whole cents and travels as text with two decimals ("58.70"). See docs/spec.md, "Amounts".
//
// Amounts are read digit by digit, never through floating point: Number("8.20") * 100 is 819.9999999999999.
// The largest amount accepted is 10,000,000.00, so every sum the service computes stays an exact integer.

const AMOUNT = /^(\d+)(?:\.(\d{1,2}))?$/;
const MAX_CENTS = 1_000_000_000;

// Whole cents of an amount given as the string "58.70" or the number 58.7, or null when it is not one.
// Only strings and finite numbers are amounts: arrays, objects and booleans are refused, not coerced.
function toCents(value) {
  let text;
  if (typeof value === 'string') text = value;
  else if (typeof value === 'number' && Number.isFinite(value)) text = String(value);
  else return null;
  const m = AMOUNT.exec(text);
  if (!m) return null;
  const whole = m[1].replace(/^0+(?=\d)/, '');
  if (whole.length > 8) return null;
  const cents = Number(whole) * 100 + Number((m[2] ?? '').padEnd(2, '0'));
  return cents > 0 && cents <= MAX_CENTS ? cents : null;
}

// "-4.10" for -410.
function formatCents(cents) {
  const sign = cents < 0 ? '-' : '';
  const abs = Math.abs(cents);
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
}

// Splits cents evenly between people, in the order given; the cents left over go one each to the first ones.
// Returns [[person, cents], ...].
function splitEvenly(cents, people) {
  const base = Math.floor(cents / people.length);
  let rest = cents - base * people.length;
  return people.map((person) => {
    const share = base + (rest > 0 ? 1 : 0);
    if (rest > 0) rest -= 1;
    return [person, share];
  });
}

module.exports = { toCents, formatCents, splitEvenly, MAX_CENTS };
