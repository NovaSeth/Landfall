'use strict';
const { normalizeName } = require('./text.js');

// Groups of ids of customers that share the same name: one array per group, only groups with at least two
// customers, in order of first appearance.
function findDuplicates(customers) {
  const groups = new Map();
  for (const customer of customers) {
    const key = normalizeName(customer.name);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(customer.id);
  }
  return [...groups.values()].filter((ids) => ids.length > 1);
}

module.exports = { findDuplicates };
