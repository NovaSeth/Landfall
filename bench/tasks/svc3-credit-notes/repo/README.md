# ledgerly

Billing for small agencies: customers, invoices and payments, as a multi-tenant JSON API. Node 22, no dependencies.

- `docs/conventions.md`: the rules every module follows (auth and roles, errors, money, lists, idempotency, audit).
- `docs/customers.md`, `docs/invoices.md`, `docs/payments.md`: the modules.
- `src/app.js`: `createApp(deps)`, the router and the error handler. `src/modules/`: one file per module.
  `src/lib/`: shared helpers. `src/store.js`, `src/api-keys.js`: the store and the API keys.
- `npm test` runs the tests (Node's built-in runner).
