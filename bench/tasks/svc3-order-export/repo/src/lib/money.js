'use strict';

// Minor-unit digits of the currencies shops sell in (ISO 4217).
const EXPONENT = { EUR: 2, USD: 2, GBP: 2, PLN: 2, SEK: 2, JPY: 0, KWD: 3 };

// Integer minor units -> decimal string with the currency's digits: (1230, 'EUR') -> "12.30", (1200, 'JPY') -> "1200".
function formatMinor(minor, currency) {
  const exponent = EXPONENT[currency] ?? 2;
  const sign = minor < 0 ? '-' : '';
  const digits = String(Math.abs(minor));
  if (exponent === 0) return `${sign}${digits}`;
  const padded = digits.padStart(exponent + 1, '0');
  return `${sign}${padded.slice(0, -exponent)}.${padded.slice(-exponent)}`;
}

module.exports = { EXPONENT, formatMinor };
