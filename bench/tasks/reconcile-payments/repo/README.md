# ledger-reconcile

Bookkeeping helpers for a small company that issues invoices and receives bank transfers. A nightly job loads the
year's ledger (all invoices and all incoming transfers, roughly 30 000 of each) and passes it to these functions in one
call.

- `src/invoices.js` - invoice helpers: `isInvoiceNumber(text)` and `totalsByCustomer(invoices)`.
- `src/reconcile.js` - `reconcile(invoices, transfers)`: decides which transfer paid which invoice.
- `npm test` runs the tests (Node's built-in runner, no dependencies).

## Data

An invoice is `{ number, customer, amount, issuedOn }`, for example
`{ number: 'FV/123/2026', customer: 'Jan Kowalski', amount: 12300, issuedOn: '2026-03-01' }`.
Invoice numbers look like `FV/<sequence>/<year>` and are unique.

A transfer is `{ id, date, title, amount, sender }`, for example
`{ id: 'TR-000123', date: '2026-03-04', title: 'Zapłata za FV/123/2026', amount: 12300, sender: 'Jan Kowalski' }`.
`date` is `YYYY-MM-DD`; `title` is free text typed by the payer.

All amounts are integers in grosze (1/100 PLN). Most customers pay for one of a few subscription plans, so many invoices
carry the same amount.

## Matching rule

A transfer **matches** an invoice when both hold:

1. its title contains the invoice number as a whole token: the comparison ignores case, and the character right before
   the number and the character right after it (where there is one) are neither a letter, a digit nor `/`.
   `Zapłata FV/1/2026.` and `(fv/1/2026)` mention `FV/1/2026`; `FV/11/2026`, `FV/1/20261`, `XFV/1/2026` and
   `FV/1/2026/K` do not;
2. its amount equals the invoice amount exactly.

An invoice is paid by at most one transfer and a transfer pays at most one invoice. Transfers are assigned in
chronological order (by `date`, ties broken by `id` in ascending string order): each transfer pays the first invoice
mentioned in its title that it matches and that is not paid yet. A transfer that pays nothing is unmatched.

## Conventions

- Functions in `src/` never modify their arguments: the same ledger arrays are used afterwards to print the report.
- Results keep the order of the input lists.
