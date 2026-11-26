'use strict';

// Supported currencies and their number of minor-unit digits (ISO 4217).
const EXPONENT = { EUR: 2, USD: 2, GBP: 2, PLN: 2, CHF: 2, SEK: 2, JPY: 0, BHD: 3 };

const isCurrency = (code) => typeof code === 'string' && Object.hasOwn(EXPONENT, code);

// A decimal string in major units ("12.50", "-5", "1000") -> an integer number of minor units, or null when the text is
// not an amount in this currency: no exponent notation, no thousands separators, no spaces, no more decimals than the
// currency has, at most 12 integer digits. A leading "-" is allowed (invoice lines may be discounts); callers that
// need a positive amount check that themselves.
function parseAmount(text, currency) {
  if (typeof text !== 'string' || !isCurrency(currency)) return null;
  const match = /^(-?)(0|[1-9][0-9]{0,11})(?:\.([0-9]+))?$/.exec(text);
  if (!match) return null;
  const exponent = EXPONENT[currency];
  const fraction = match[3] ?? '';
  if (fraction.length > exponent) return null;
  const minor = Number(match[2]) * 10 ** exponent + (exponent ? Number(fraction.padEnd(exponent, '0')) : 0);
  if (minor === 0) return 0;
  return match[1] ? -minor : minor;
}

// An integer number of minor units -> the decimal string the API returns ("12.50", "1000", "1.005").
function formatAmount(minor, currency) {
  const exponent = EXPONENT[currency];
  const sign = minor < 0 ? '-' : '';
  const digits = String(Math.abs(minor));
  if (exponent === 0) return `${sign}${digits}`;
  const padded = digits.padStart(exponent + 1, '0');
  return `${sign}${padded.slice(0, -exponent)}.${padded.slice(-exponent)}`;
}

module.exports = { EXPONENT, isCurrency, parseAmount, formatAmount };
