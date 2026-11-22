# invoicing-api

Multi-tenant HTTP API over the invoices of our customers' companies (tenants).

- `src/server.js` - `createServer({ store, apiKeys })` returns an `http.Server`; the caller decides when to listen.
  Routes live in one table keyed by `"METHOD /path"`.
- `src/auth.js` - `requireTenant(apiKeys)` wraps a route handler. The request must carry an `x-api-key` header naming
  a key in `apiKeys` (`{ [key]: tenantId }`); otherwise the answer is `401`. The handler sees the caller's tenant as
  `req.tenantId`. Every `/invoices` route is tenant-scoped and goes through this wrapper.
- `src/store.js` - `createStore(invoices)` is the in-memory data store. An invoice is
  `{ tenantId, number, customer, issueDate, net, vat, gross }`; `issueDate` is `YYYY-MM-DD` and the amounts are
  integers in grosze (1/100 PLN). `findInvoices(filter)` returns copies of the invoices whose fields equal every
  filter value; a filter field left `undefined` is not applied.
- `src/csv.js` - RFC 4180 CSV writing, amount formatting and formula neutralisation for text cells.

## Routes

- `GET /health` - `{ ok: true }`, no key needed.
- `GET /invoices` - `{ invoices: [...] }`, the caller's invoices.
- `GET /invoices/export.csv` - the caller's invoices as `text/csv` (RFC 4180, CRLF): header
  `number,customer,issueDate,net,vat,gross`, amounts in zloty with two decimals (`-23.00`). A text cell that a
  spreadsheet would read as a formula (starting with `=`, `+`, `-`, `@`, a tab or a CR) gets a leading `'`.

## Tests

`npm test` runs the tests (Node's built-in runner, no dependencies).
