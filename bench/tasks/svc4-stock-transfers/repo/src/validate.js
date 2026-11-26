'use strict';
// Body validation against a schema. A schema maps each field a route takes to its rule:
//   { type: 'warehouse_id' | 'sku' | 'integer' | 'text', required: true|false, min, max, non_zero }
// Every problem is collected as { field, issue } and the route answers 400 validation_failed with all of them.
// A field the schema does not name is a problem too (issue "unknown"): bodies are strict.
const { fail } = require('./http.js');

const TYPES = {
  warehouse_id: (v) => typeof v === 'string' && /^wh_[a-z0-9]{2,30}$/.test(v),
  sku: (v) => typeof v === 'string' && /^[A-Z0-9]{2,12}(-[A-Z0-9]{1,12}){0,3}$/.test(v),
  // JSON numbers only: no strings, no fractions, nothing beyond Number.MAX_SAFE_INTEGER.
  integer: (v) => typeof v === 'number' && Number.isSafeInteger(v),
  text: (v) => typeof v === 'string' && v.length <= 500,
};

function check(body, schema) {
  const details = [];
  const values = {};
  for (const field of Object.keys(body)) {
    if (!Object.prototype.hasOwnProperty.call(schema, field)) details.push({ field, issue: 'unknown' });
  }
  for (const [field, rule] of Object.entries(schema)) {
    const value = Object.prototype.hasOwnProperty.call(body, field) ? body[field] : undefined;
    if (value === undefined || value === null) {
      if (rule.required) details.push({ field, issue: 'required' });
      else values[field] = null;
      continue;
    }
    if (!TYPES[rule.type](value)) { details.push({ field, issue: `must_be_${rule.type}` }); continue; }
    if (rule.type === 'integer') {
      if (rule.non_zero && value === 0) { details.push({ field, issue: 'must_not_be_zero' }); continue; }
      if (rule.min !== undefined && value < rule.min) { details.push({ field, issue: `must_be_at_least_${rule.min}` }); continue; }
      if (rule.max !== undefined && value > rule.max) { details.push({ field, issue: `must_be_at_most_${rule.max}` }); continue; }
    }
    values[field] = rule.type === 'text' ? value.trim() : value;
  }
  return { values, details };
}

// check() that throws 400 validation_failed when anything is wrong.
function validate(body, schema) {
  const { values, details } = check(body, schema);
  if (details.length) throw fail.validation(details);
  return values;
}

// A query parameter that takes one value from a fixed set. Absent gives null.
function queryChoice(query, name, choices, details) {
  const all = query.getAll(name);
  if (all.length === 0) return null;
  if (all.length > 1) { details.push({ field: name, issue: 'repeated' }); return undefined; }
  if (!choices.includes(all[0])) { details.push({ field: name, issue: 'invalid' }); return undefined; }
  return all[0];
}

// A query parameter that takes one warehouse id. Absent gives null.
function queryWarehouse(query, details) {
  const all = query.getAll('warehouse_id');
  if (all.length === 0) return null;
  if (all.length > 1 || !TYPES.warehouse_id(all[0])) { details.push({ field: 'warehouse_id', issue: all.length > 1 ? 'repeated' : 'must_be_warehouse_id' }); return undefined; }
  return all[0];
}

module.exports = { check, validate, queryChoice, queryWarehouse, TYPES };
