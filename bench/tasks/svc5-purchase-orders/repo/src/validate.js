'use strict';
// Input validation helpers. A module collects every problem of a request in one checker and answers them together:
//
//   const check = createChecker();
//   const title = text(check, 'title', body.title);
//   check.done(); // throws a 422 validation_failed listing every { field, issue }
//
// Field names are paths into the request body: "estimate.minor", "lines[2].description".
const { errors } = require('./http.js');

function createChecker() {
  const details = [];
  return {
    issue(field, issue) {
      details.push({ field, issue });
    },
    has(prefix) {
      return details.some((d) => d.field === prefix || d.field.startsWith(`${prefix}.`) || d.field.startsWith(`${prefix}[`));
    },
    done() {
      if (details.length) throw errors.validation(details);
    },
  };
}

// A required (unless optional) string, trimmed, of min..max characters. Returns the trimmed text or undefined.
function text(check, field, value, { min = 1, max = 200, optional = false } = {}) {
  if (value === undefined && optional) return undefined;
  if (typeof value !== 'string') {
    check.issue(field, 'must be a string');
    return undefined;
  }
  const trimmed = value.trim();
  if (trimmed.length < min || trimmed.length > max) {
    check.issue(field, `must be ${min} to ${max} characters`);
    return undefined;
  }
  return trimmed;
}

// A calendar date "YYYY-MM-DD" that exists (no 2026-02-30). notBefore is another "YYYY-MM-DD".
function dateOnly(check, field, value, { notBefore } = {}) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    check.issue(field, 'must be a date YYYY-MM-DD');
    return undefined;
  }
  const [y, m, d] = value.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) {
    check.issue(field, 'is not a calendar date');
    return undefined;
  }
  if (notBefore && value < notBefore) {
    check.issue(field, `must not be before ${notBefore}`);
    return undefined;
  }
  return value;
}

// Money is { currency, minor }: an ISO 4217 code that must be the organisation's currency, and an amount in minor
// units (cents) that is a non-negative safe integer. Returns a fresh { currency, minor } or undefined.
function money(check, field, value, orgCurrency) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    check.issue(field, 'must be an object { currency, minor }');
    return undefined;
  }
  let ok = true;
  if (value.currency !== orgCurrency) {
    check.issue(`${field}.currency`, `must be ${orgCurrency}, the organisation's currency`);
    ok = false;
  }
  if (!Number.isSafeInteger(value.minor) || value.minor < 0) {
    check.issue(`${field}.minor`, 'must be a non-negative integer amount in minor units');
    ok = false;
  }
  return ok ? { currency: orgCurrency, minor: value.minor } : undefined;
}

function oneOf(check, field, value, allowed, { optional = false } = {}) {
  if (value === undefined && optional) return undefined;
  if (!allowed.includes(value)) {
    check.issue(field, `must be one of ${allowed.join(', ')}`);
    return undefined;
  }
  return value;
}

// The current date in UTC as "YYYY-MM-DD", from the injected clock.
function today(clock) {
  return new Date(clock.now()).toISOString().slice(0, 10);
}

module.exports = { createChecker, text, dateOnly, money, oneOf, today };
