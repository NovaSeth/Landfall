# invoicing-api

Small HTTP service that keeps our invoices and answers questions about them.

- `src/config.js` - `loadConfig(env)` builds the configuration from an environment object
  (`process.env` in production, a plain object in tests). Every setting the service needs is read here;
  nothing else touches `process.env`.
- `src/store.js` - `createStore(invoices)` is the in-memory invoice store (async, like the database adapter
  it stands in for). It hands out copies: change an invoice by saving it back.
- `src/server.js` - `createServer({ store, config })` returns an `http.Server`; the caller decides when to listen.
- `src/index.js` - production entry point (`npm start`).

## Invoices

`GET /invoices/:id` returns one invoice as JSON, 404 when there is none:

| field        | meaning                                         |
|--------------|-------------------------------------------------|
| `id`         | invoice number, e.g. `INV-2026-0001`            |
| `customer`   | customer name                                   |
| `amount`     | total due, integer, in grosze                   |
| `currency`   | always `PLN` for now                            |
| `status`     | `"open"` or `"paid"`                            |
| `paidAmount` | sum received so far, integer, in grosze         |

`GET /health` answers `{ "ok": true }`.

## Tests

`npm test` runs the tests with Node's built-in runner (Node 22, no dependencies).
