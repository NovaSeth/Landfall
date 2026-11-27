# merchdesk

Back-office API of the merch shop: orders (read-only, from the storefront) and exchanges. The behaviour is specified
in `docs/spec.md`.

- `src/app.js` - `createApp(deps)` returns an `http.Server`; every dependency is injected.
- `src/http.js` - problem details, bodies, router. `src/pagination.js` - offset pages.
- `src/money.js` - decimal-string amounts and cent arithmetic. `src/dates.js` - shop days (Europe/Berlin).
- `src/db.js` - in-memory tables and named locks with the interface of the production client.
- `src/modules/` - one file per resource, registered in `src/app.js`.
- `npm test` runs the tests (`node:test`, no dependencies).

State lives in `deps.db`, time comes from `deps.clock`.
