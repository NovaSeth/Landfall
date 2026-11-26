# ledger

Invoices for our tenants, as an HTTP API. The contract is `docs/spec.md`.

We are moving every module off the old stack in `legacy/` (a hand-rolled router with callback handlers and a
per-tenant table layer) onto the new one in `src/`:

- `src/kit.js` - the app kit: routes with async handlers, JSON bodies, responses as plain objects.
- `src/db.js` - the document store, with the interface of the database client used in production (asynchronous,
  copies in and out, one store for all tenants).
- `src/api-keys.js` - API keys with their tenant, user and role.
- `src/server.js` - `createServer(deps)`, which mounts the modules on the app.

The invoices module is the next one to move: `legacy/invoices.js` becomes `src/invoices.js`. Once it is done the
legacy files are deleted.

`npm test` runs the tests (Node's built-in runner, no dependencies).

## Conventions

- State lives in the injected `db`; nothing is global to the process.
- Time comes from `deps.clock`, never from `Date.now()`, so tests can freeze it.
