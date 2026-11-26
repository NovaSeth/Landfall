'use strict';
// Money. On the wire an amount is { "value": "25.00", "currency": "EUR" }: value is a decimal string with exactly as
// many decimals as the currency has minor units (EUR "25.00", JPY "500"). Inside, amounts are integers of minor units
// (cents, yen), never floating point. docs/conventions.md has the rules.

const EXPONENTS = { EUR: 2, GBP: 2, CHF: 2, JPY: 0 };

// Parses `amount` for `currency`, recording problems in `errors` under `pointer`. Returns minor units or undefined.
function parseAmount(amount, currency, pointer, errors) {
  if (amount === undefined || amount === null) { errors.push({ pointer, detail: 'is required' }); return undefined; }
  if (typeof amount !== 'object' || Array.isArray(amount)) { errors.push({ pointer, detail: 'must be an object { value, currency }' }); return undefined; }
  if (amount.currency !== currency) { errors.push({ pointer: `${pointer}/currency`, detail: `must be ${currency}` }); return undefined; }
  const exponent = EXPONENTS[currency];
  const pattern = exponent === 0 ? /^(0|[1-9][0-9]{0,11})$/ : new RegExp(`^(0|[1-9][0-9]{0,11})\\.[0-9]{${exponent}}$`);
  if (typeof amount.value !== 'string' || !pattern.test(amount.value)) {
    errors.push({ pointer: `${pointer}/value`, detail: exponent === 0 ? 'must be a whole number as a string' : `must be a decimal string with ${exponent} decimals` });
    return undefined;
  }
  return Number(amount.value.replace('.', ''));
}

// Minor units -> { value, currency }.
function formatAmount(minor, currency) {
  const exponent = EXPONENTS[currency];
  if (exponent === 0) return { value: String(minor), currency };
  const text = String(minor).padStart(exponent + 1, '0');
  return { value: `${text.slice(0, -exponent)}.${text.slice(-exponent)}`, currency };
}

// Whole major units -> minor units of a currency (limits are written in major units).
const major = (units, currency) => units * 10 ** EXPONENTS[currency];

module.exports = { parseAmount, formatAmount, major, EXPONENTS };
