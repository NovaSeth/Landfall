'use strict';
// Field validation. Each helper reads one field of a request body, records what is wrong with it in `fields`
// (field name -> message) and returns the cleaned value, or undefined. A route collects every problem first and then
// answers 422 with all of them at once (see docs/conventions.md).
const crypto = require('node:crypto');

const MAX_TEXT = 500;
const ID_PATTERN = /^[a-z]{1,4}_[A-Za-z0-9]{1,40}$/;

function requiredId(body, name, fields) {
  const value = body[name];
  if (value === undefined || value === null || value === '') { fields[name] = 'is required'; return undefined; }
  if (typeof value !== 'string' || !ID_PATTERN.test(value)) { fields[name] = 'must be an id'; return undefined; }
  return value;
}

// Optional free text: absent or null gives null; otherwise a string of at most 500 characters, trimmed.
function optionalText(body, name, fields) {
  const value = body[name];
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') { fields[name] = 'must be text'; return undefined; }
  if (value.length > MAX_TEXT) { fields[name] = `must be at most ${MAX_TEXT} characters`; return undefined; }
  return value.trim();
}

// A calendar date, YYYY-MM-DD, that exists.
function requiredDate(body, name, fields) {
  const value = body[name];
  if (value === undefined || value === null || value === '') { fields[name] = 'is required'; return undefined; }
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) { fields[name] = 'must be a date (YYYY-MM-DD)'; return undefined; }
  const parsed = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) { fields[name] = 'must be a date (YYYY-MM-DD)'; return undefined; }
  return value;
}

// An instant, ISO 8601 with Z or an offset. Returns it as UTC ISO text with milliseconds.
function requiredInstant(body, name, fields) {
  const value = body[name];
  if (value === undefined || value === null || value === '') { fields[name] = 'is required'; return undefined; }
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/.test(value)) {
    fields[name] = 'must be a date and time with Z or an offset'; return undefined;
  }
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) { fields[name] = 'must be a date and time with Z or an offset'; return undefined; }
  return parsed.toISOString();
}

// One value from a fixed set, given in the query string (a URLSearchParams). Absent gives null.
function queryChoice(query, name, choices, fields) {
  const values = query.getAll(name);
  if (values.length === 0) return null;
  if (values.length > 1 || !choices.includes(values[0])) { fields[name] = `must be one of ${choices.join(', ')}`; return undefined; }
  return values[0];
}

function newId(prefix) {
  return `${prefix}_${crypto.randomBytes(12).toString('base64url').replace(/[-_]/g, '').slice(0, 16).padEnd(16, '0')}`;
}

module.exports = { requiredId, optionalText, requiredDate, requiredInstant, queryChoice, newId, MAX_TEXT };
