'use strict';
const { normalizeName } = require('./text.js');

// A new array in alphabetical order of name. Array.prototype.sort is stable, so equal names keep their list order.
function sortByName(customers) {
  return customers
    .map((customer) => ({ customer, key: normalizeName(customer.name) }))
    .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))
    .map(({ customer }) => customer);
}

module.exports = { sortByName };
