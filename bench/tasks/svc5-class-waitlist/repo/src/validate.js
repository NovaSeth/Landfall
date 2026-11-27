'use strict';
const { fail } = require('./errors.js');

// The shared validator (docs/conventions.md, "Input"). A schema maps field names to rules:
//   { type: 'string', min, max, pattern, optional }
//   { type: 'integer', min, max, optional }
//   { type: 'number', min, max, optional }        (finite numbers)
//   { type: 'boolean', optional }
//   { type: 'enum', values: [...], optional }
// validate(schema, value, where) returns a new object holding only the fields of the schema, or throws
// fail('invalid_input') naming the first field that is wrong. Fields the schema does not name are refused.
function validate(schema, value, where = 'body') {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw fail('invalid_input', `${where} must be a JSON object`, { field: where });
  }
  const out = {};
  for (const name of Object.keys(value)) {
    if (!Object.prototype.hasOwnProperty.call(schema, name)) {
      throw fail('invalid_input', `${where}.${name} is not a known field`, { field: `${where}.${name}` });
    }
  }
  for (const [name, rule] of Object.entries(schema)) {
    const field = `${where}.${name}`;
    const present = Object.prototype.hasOwnProperty.call(value, name) && value[name] !== undefined;
    if (!present) {
      if (rule.optional) continue;
      throw fail('invalid_input', `${field} is required`, { field });
    }
    out[name] = check(rule, value[name], field);
  }
  return out;
}

function check(rule, v, field) {
  const bad = (why) => fail('invalid_input', `${field} ${why}`, { field });
  switch (rule.type) {
    case 'string':
      if (typeof v !== 'string') throw bad('must be a string');
      if (rule.min !== undefined && v.length < rule.min) throw bad(`must have at least ${rule.min} characters`);
      if (rule.max !== undefined && v.length > rule.max) throw bad(`must have at most ${rule.max} characters`);
      if (rule.pattern && !rule.pattern.test(v)) throw bad('has the wrong format');
      return v;
    case 'integer':
      if (!Number.isSafeInteger(v)) throw bad('must be an integer');
      if (rule.min !== undefined && v < rule.min) throw bad(`must be at least ${rule.min}`);
      if (rule.max !== undefined && v > rule.max) throw bad(`must be at most ${rule.max}`);
      return v;
    case 'number':
      if (typeof v !== 'number' || !Number.isFinite(v)) throw bad('must be a number');
      if (rule.min !== undefined && v < rule.min) throw bad(`must be at least ${rule.min}`);
      if (rule.max !== undefined && v > rule.max) throw bad(`must be at most ${rule.max}`);
      return v;
    case 'boolean':
      if (typeof v !== 'boolean') throw bad('must be true or false');
      return v;
    case 'enum':
      if (!rule.values.includes(v)) throw bad(`must be one of ${rule.values.join(', ')}`);
      return v;
    default:
      throw new TypeError(`unknown rule type ${rule.type} for ${field}`);
  }
}

module.exports = { validate };
