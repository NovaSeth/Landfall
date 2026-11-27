'use strict';
// Money is computed in whole cents and travels as text with two decimals ("58.70"). See docs/spec.md, "Amounts".

const AMOUNT = /^\d+(?:\.\d{1,2})?$/;

// Whole cents of an amount given as "58.70" or 58.7, or null when it is not a positive amount with at most two
// decimals.
function toCents(value) {
  const text = String(value);
  if (!AMOUNT.test(text)) return null;
  const cents = Math.floor(Number(text) * 100);
  return cents > 0 ? cents : null;
}

// "-4.10" for -410.
function formatCents(cents) {
  const sign = cents < 0 ? '-' : '';
  const abs = Math.abs(cents);
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
}

// Splits cents evenly between people, in the order given; the cents left over go one each to the first ones.
// Returns { [person]: cents }.
function splitEvenly(cents, people) {
  const base = Math.floor(cents / people.length);
  let rest = cents - base * people.length;
  const shares = {};
  for (const person of people) {
    shares[person] = base + (rest > 0 ? 1 : 0);
    if (rest > 0) rest -= 1;
  }
  return shares;
}

module.exports = { toCents, formatCents, splitEvenly };
