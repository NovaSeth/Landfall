'use strict';

// Fold Polish letters for search: decompose accents away and handle ł, which does not decompose.
function fold(s) {
  return String(s ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/ł/g, 'l')
    .replace(/Ł/g, 'L')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

// Customers whose name contains the query, in list order. A blank query finds nothing.
function searchCustomers(customers, query) {
  const needle = fold(query);
  if (!needle) return [];
  return customers.filter((customer) => fold(customer.name).includes(needle));
}

module.exports = { searchCustomers };
