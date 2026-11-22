# invoice-totals

Totals for the VAT invoices we issue in Poland (the numbers that end up in the JPK file).

- `src/rates.js` - the VAT rates we use, in the order they are printed on an invoice.
- `src/money.js` - formats an integer amount of grosze for display (`formatPLN(123450)` is `"1 234,50 zł"`).
- `src/totals.js` - `computeTotals(lines)`: net, VAT and gross of an invoice, in total and per rate.
- `npm test` runs the tests (Node's built-in runner, no dependencies).

## Invoice lines

A line is `{ quantity, unitPrice, rate }` as it arrives from the invoice form:

- `quantity` and `unitPrice` are decimal strings with a dot, for example `"2"`, `"1.5"`, `"0.125"`, `"19.99"`, `"-3"`.
- `rate` is one of `23`, `8`, `5`, `0` (numbers) or `"zw"`.

## Rounding rules

- Amounts are PLN with two decimals (whole grosze).
- Quantities have at most three decimals and unit prices at most two. Correction lines are negative (a negative quantity or a negative unit price).
- A line's net is quantity times unit price, rounded half away from zero to the grosz (`0.125` becomes `0.13`, `-0.125` becomes `-0.13`).
- VAT is computed per rate on the SUM of the line nets at that rate, and rounded half away from zero to the grosz. It is never computed per line.
- Gross is net plus VAT, per rate and for the whole invoice. The invoice's net and VAT are the sums of the per-rate values.
- Rates are 23, 8, 5, 0 and `"zw"` (exempt: no VAT). Exempt and 0% are different rates and are reported separately.
- Per-rate totals are listed in the order 23, 8, 5, 0, zw, one entry for each rate that occurs on the invoice.
- In results, amounts are strings with exactly two decimals, a dot and no thousands separator: `"1234.50"`, `"-0.05"`, `"0.00"`.
