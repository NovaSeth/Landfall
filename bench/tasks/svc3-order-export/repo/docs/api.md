# Endpoints

## Orders (packer and up)

- `GET /orders?status=`: a list, oldest first. Each order:
  `{ id, number, placedAt, placedAtLocal, status, items: [{ sku, title, quantity }], total, currency, shipping, note }`,
  plus `customer: { id, name, email, phone }` for support and up (contact masked for support).
- `GET /orders/:id`: one order, or 404.

## Customers (support and up)

- `GET /customers`: a list, oldest first: `{ id, name, email, phone, createdAt, lifetimeValue, currency }`.
- `GET /customers/:id`: one customer, or 404.

## Exports

An export is a CSV file of the shop's data for people to open in a spreadsheet.

- RFC 4180: a header row, then one row per record, every row ending in CRLF; fields with commas, quotes or line
  breaks are quoted (`lib/csv.js`).
- `content-type: text/csv; charset=utf-8`, `content-disposition: attachment; filename="<what>-<shop slug>-<today>.csv"`
  (today in the shop's time zone), `cache-control: no-store`, `x-content-type-options: nosniff`.
- Rows oldest first. Amounts, dates and times as in `docs/conventions.md` (shop currency, shop time zone).
- Contact details follow the personal-data rules for the role of whoever exports.
- Every export is audited (`export.<what>`).

### `GET /exports/customers.csv` (support and up)

Optional `?since=YYYY-MM-DD`: customers created on that day (shop time) or later. Columns:

`customer_id, name, email, phone, created_at, lifetime_value, currency`
