'use strict';
const { normalizeName } = require('./text.js');

// Customers whose name contains the query, in list order. A blank query finds nothing.
function searchCustomers(customers, query) {
  const needle = normalizeName(query);
  if (!needle) return [];
  return customers.filter((customer) => normalizeName(customer.name).includes(needle));
}

module.exports = { searchCustomers };
