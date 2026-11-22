# invoice-split

Money helpers used by the invoicing service. All amounts are integers in cents (grosze); nothing here uses floating-point money.

- `src/split.js` - `splitAmount(totalCents, parts)` splits a total into `parts` shares, for installment plans and for
  splitting a bill between people. The shares are whole cents, add up exactly to the total and differ by at most one
  cent; the larger shares come first. A total that is not a non-negative whole number of cents, or a part count that is
  not a positive integer, throws a `RangeError`.
- `src/installments.js` - `planInstallments(totalCents, count, firstDue)` turns a total into monthly installments
  (`[{ due: 'YYYY-MM-DD', amountCents }]`) starting on `firstDue` (day of month 1 to 28).

## Tests

`npm test` runs the whole suite with Node's built-in runner (no dependencies). CI runs the same command on every push
to `main` and blocks releases while it fails.
