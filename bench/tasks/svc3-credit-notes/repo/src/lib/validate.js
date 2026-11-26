'use strict';
const { validationFailed } = require('./errors.js');
const { parseAmount } = require('./money.js');

const MAX_TEXT = 500;

// Collects field problems for one body and throws them together: const v = checker(body); ...; v.done().
function checker(body) {
  const details = [];
  const fail = (field, issue) => { details.push({ field, issue }); return undefined; };
  return {
    fail,
    // A trimmed string of 1..max characters (or undefined when optional and absent).
    text(field, { required = true, max = MAX_TEXT } = {}) {
      const value = body[field];
      if (value === undefined || value === null) return required ? fail(field, 'is required') : undefined;
      if (typeof value !== 'string') return fail(field, 'must be a string');
      const trimmed = value.trim();
      if (trimmed.length === 0) return required ? fail(field, 'is required') : undefined;
      if (trimmed.length > max) return fail(field, `must be at most ${max} characters`);
      return trimmed;
    },
    // One of the given values.
    oneOf(field, values, { required = true } = {}) {
      const value = body[field];
      if (value === undefined || value === null) return required ? fail(field, 'is required') : undefined;
      if (typeof value !== 'string' || !values.includes(value)) return fail(field, `must be one of ${values.join(', ')}`);
      return value;
    },
    // An integer in [min, max].
    integer(field, { min, max, value = body[field] } = {}) {
      if (!Number.isSafeInteger(value) || value < min || value > max) return fail(field, `must be an integer from ${min} to ${max}`);
      return value;
    },
    // An amount string in the currency, as integer minor units. positive: must be greater than zero.
    amount(field, currency, { positive = true, value = body[field] } = {}) {
      if (value === undefined || value === null) return fail(field, 'is required');
      const minor = parseAmount(value, currency);
      if (minor === null) return fail(field, `must be an amount in ${currency} as a string, for example "12.50"`);
      if (positive && minor <= 0) return fail(field, 'must be greater than zero');
      return minor;
    },
    // A calendar date "YYYY-MM-DD".
    date(field) {
      const value = body[field];
      if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return fail(field, 'must be a date YYYY-MM-DD');
      const parsed = new Date(`${value}T00:00:00Z`);
      if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) return fail(field, 'is not a calendar date');
      return value;
    },
    get failed() { return details.length > 0; },
    done() { if (details.length) throw validationFailed(details); },
  };
}

module.exports = { checker, MAX_TEXT };
