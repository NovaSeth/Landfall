# inventory

Stock per warehouse and SKU for our three warehouses and the shop back rooms. A small HTTP service, Node only, no
dependencies.

- `src/app.js`: `createApp(deps)` returns an `http.Server`; the caller decides when to listen.
- `src/http.js`: errors, bodies, routing, page tokens. `src/validate.js`: body schemas. `src/access.js`: warehouse
  roles. `src/idempotency.js`: `Idempotency-Key` handling.
- `src/adjustments.js`, `src/stock.js`: the modules. `src/transfers.js` is mounted and still empty.
- `src/store.js`: `createStore()`, in memory, with the interface of the production database client (asynchronous,
  copies). Production runs several processes against one database, so nothing is kept in process memory.
- `src/directory.js`: `createDirectory({ warehouses, products, users })`, master data from the ERP.
- `docs/api-conventions.md` first, then `docs/adjustments.md` and `docs/stock.md`.
- `npm test` runs the tests (Node's built-in runner).

## `createApp` dependencies

| dependency | what |
| --- | --- |
| `store` | `createStore()`: records (`insert`, `get`, `find`, `update`, `remove`) and stock (`getStock`, `changeStock`, `listStock`). |
| `directory` | `createDirectory(...)`: `userForToken(token)`, `warehouse(id)`, `product(sku)`. |
| `clock` | `clock.now()`, milliseconds since the epoch; the only source of time. |
| `logger` | `info`, `warn`, `error` (message, fields). Optional. |
