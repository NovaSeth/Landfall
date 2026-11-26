'use strict';
// Field rules for request bodies. Each reads one field, records what is wrong in `fields` and returns the cleaned
// value (undefined when invalid). Routes collect all problems and answer 400 validation_error with all of them.

function text(body, name, { required = false, max }, fields) {
  const value = body[name];
  if (value === undefined || value === null || (typeof value === 'string' && value.trim() === '')) {
    if (required) fields[name] = 'required';
    return null;
  }
  if (typeof value !== 'string') { fields[name] = 'must be text'; return undefined; }
  if (value.length > max) { fields[name] = `at most ${max} characters`; return undefined; }
  return value.trim();
}

function instant(body, name, fields) {
  const value = body[name];
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/.test(value) || Number.isNaN(Date.parse(value))) {
    fields[name] = value === undefined || value === null ? 'required' : 'must be an ISO 8601 date and time with offset';
    return undefined;
  }
  return new Date(value).toISOString();
}

function personId(body, name, fields) {
  const value = body[name];
  if (typeof value !== 'string' || !/^[a-z]{2,4}_[A-Za-z0-9]{1,40}$/.test(value)) { fields[name] = value === undefined ? 'required' : 'must be an id'; return undefined; }
  return value;
}

module.exports = { text, instant, personId };
