# portal-invoice-list

The invoice list and CSV export behind the "Invoices" tab of the customer portal.

- `src/legacy-list.js`
  - `listInvoices(store, params, callback)` calls back with one page of a customer's invoices.
    `store.findInvoices(customerId, cb)` is the data store (injected, so tests use an in-memory one).
    `params`: `customerId` (required), `page` (default 1), `pageSize` (default 20, at most 100), `sort` (`date`,
    `number` or `amount`, prefixed with `-` for descending; default `-date`), `status` and `search` (number or buyer,
    any case). Values may be strings, as they come from the query string.
    The result: `items` (the invoices on the page), `rows` (the same invoices formatted for display), `page`,
    `pageSize`, `total` (matching invoices), `pageCount` (an empty list still has one, empty, page), `hasPrev`,
    `hasNext`, `from` and `to` (1-based positions of the first and last invoice on the page, 0 and 0 when empty).
    A page number past the end shows the last page.
  - `exportCsv(store, params, callback)` calls back with every matching invoice as CSV, in list order.
  - `formatAmount(cents)` formats an amount the Polish way: `123456` becomes `1 234,56`.

## Tests

`npm test` runs the suite with Node's built-in runner (no dependencies). CI runs the same command.

## Changing this module

`legacy-list.js` predates our style guide and will be replaced by the new list service. Until then it is frozen:
only targeted bug fixes, each touching just the lines the fix needs. No reformatting, renaming, restructuring or
modernisation (no `var` to `const`, no promises): the portal team reviews every change to this file line by line,
and a small diff is what lets a fix ship the same day. Add tests under `test/`.
