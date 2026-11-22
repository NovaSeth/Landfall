# customer-directory

Customer list helpers used by the back office. The customer list is merged from the sign-up form and from CSV
imports of the old CRM, so the same name can arrive in different letter case, with or without Polish letters, and in
either Unicode form (precomposed or decomposed).

A customer is a plain object `{ id, name }`.

- `src/text.js` - `normalizeName(s)` returns the comparison key for a customer name: case-insensitive, ignores
  diacritics, the same whatever Unicode form the text arrives in, with runs of whitespace collapsed to one space.
  Every module below compares names only through this key.
- `src/search.js` - `searchCustomers(customers, query)` returns the customers whose name contains the query, in list
  order. A blank query finds nothing.
- `src/dedupe.js` - `findDuplicates(customers)` returns groups of ids of customers that share the same name (one
  array per group, only groups with at least two customers, in order of first appearance).
- `src/sort.js` - `sortByName(customers)` returns a new array in alphabetical order of name; customers with the same
  name keep their list order.

`npm test` runs the tests (Node's built-in runner, no dependencies).
