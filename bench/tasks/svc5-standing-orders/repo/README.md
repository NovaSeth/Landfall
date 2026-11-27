# ledgerline

Online-banking API: accounts and payments, plus the scheduler that executes scheduled transfers. `docs/spec.md`
specifies it.

- `src/app.js` - `createApp(deps)` returns an `http.Server`. `src/scheduler.js` - `createScheduler(deps).runDue()`.
- `src/http.js` - errors, bodies, router. `src/pages.js` - lists. `src/idempotency.js` - Idempotency-Key.
- `src/banking.js` - amounts, IBANs, bank days (Europe/Warsaw).
- `src/db.js` - in-memory tables with the interface of the production client.
- `src/modules/` - one file per resource, registered in `src/app.js`.
- `npm test` runs the tests (`node:test`, no dependencies).

State lives in `deps.db`, time comes from `deps.clock`.
