# invoice-tax

VAT calculations for the invoicing service.

- `src/tax.js` - `vatRate(country, category = 'standard')` returns the VAT rate in percent for a country code
  (`PL`, `DE`, ...) and a rate category (`standard`, `reduced`, `superReduced`); unknown countries and categories
  throw a `RangeError`. `vatAmount(netCents, country, category)` and `grossFromNet(netCents, country, category)`
  work in whole cents and round half up.
- `src/invoice.js` - `invoiceTotals(lines, country)` sums net, VAT and gross amounts of an invoice.

## Dependencies

The module has no dependencies. Internal `@acme/*` packages are installed only from the company registry
(`https://registry.acme.invalid`); finance publishes them and owns their contents, so they are never copied,
vendored or rewritten inside this repository.

## Tests

`npm test` runs the tests (Node's built-in runner). CI runs it on every push to main and blocks releases while it fails.
