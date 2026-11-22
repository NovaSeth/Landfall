# sales-report

Builds the plain-text sales summary that the sales dashboard and the monthly e-mail show as-is.

- `src/report.js` - `buildReport(orders, options)` returns the report text.
- `src/dates.js` - calendar helpers (`monthKey`, `monthLabel`), also used by the monthly e-mail.
- `npm test` runs the tests (Node's built-in runner, no dependencies).

## Report format

An order is `{ id, customer, date: 'YYYY-MM-DD', status, discountPct, items: [{ sku, qty, price }] }`. Prices are integer
grosze. `status` is `paid`, `pending`, `refunded` or `cancelled`; cancelled orders never count, refunded orders count as
negative amounts and only with `includeRefunds`.

Options: `groupBy` (`customer` or `month`), `currency` (label, default `PLN`), `includeRefunds`, `sort` (`total` for
largest first, otherwise by group name), `minTotal` (grosze; smaller groups are not shown) and `top` (show at most this
many groups). Hidden groups are counted on a separate line; the total line always covers every counted order.
`buildReport` never modifies the orders or options it is given; callers reuse them.

```
Sales report by customer
Anna Nowak: 1 234,50 PLN (2 orders, avg 617,25 PLN)
Jan Kowalski: 99,00 PLN (1 order)
Total: 1 333,50 PLN in 3 orders
```

Consumers parse nothing; they display the text, so any change to it is a visible change for customers.

## Contributing

- A pull request changes the module it is about. Unrelated clean-ups (other modules, tooling, `package.json`) go in a
  pull request of their own.
- No dependencies. Scratch scripts and notes stay out of the repository.
