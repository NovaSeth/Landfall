'use strict';

// Building blocks for store filters (docs/store.md).
//
// Text from requests never becomes part of a filter: filters are fixed strings with "?" placeholders, and the text
// goes in as parameters, which the store always treats as values. (Escaping by hand would have to get every rule of
// the literal syntax right - doubled quotes, backslash escapes, comments - and a single miss lets one account's
// search read another's contacts.)

// The filter and parameters for the contacts of an account, narrowed by the optional search text and company.
function contactQuery(account, { q, company } = {}) {
  let filter = 'account = ?';
  const params = [String(account)];
  if (q) {
    filter += ' AND (name CONTAINS ? OR email CONTAINS ?)';
    params.push(q, q);
  }
  if (company) {
    filter += ' AND company = ?';
    params.push(company);
  }
  return { filter, params };
}

// A string literal for a filter, for the rare case where a literal must be written out (logging, ad-hoc tools):
// backslashes and single quotes are both escaped, so no text can end the literal. Prefer placeholders.
function literal(text) {
  return `'${String(text).replace(/\\/g, '\\\\').replace(/'/g, "''")}'`;
}

module.exports = { contactQuery, literal };
