'use strict';

// Building blocks for store filters (docs/store.md).

// A string literal for a filter. Apostrophes would end the literal early, so they are taken out.
function literal(text) {
  return `'${String(text).replace(/'/g, '')}'`;
}

// The filter for the contacts of an account, narrowed by the optional search text and company.
function contactFilter(account, { q, company } = {}) {
  let filter = `account = ${literal(account)}`;
  if (q) filter += ` AND (name CONTAINS ${literal(q)} OR email CONTAINS ${literal(q)})`;
  if (company) filter += ` AND company = ${literal(company)}`;
  return filter;
}

module.exports = { literal, contactFilter };
