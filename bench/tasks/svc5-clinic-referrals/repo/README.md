# carenote

Practice API for small clinics: patients, the provider directory and appointments. `docs/spec.md` specifies it.

- `src/app.js` - `createApp(deps)` returns an `http.Server`; all dependencies are injected.
- `src/http.js` - errors, bodies, JSON responses, router. `src/lists.js` - limit/offset lists.
- `src/db.js` - in-memory tables with the interface of the production client.
- `src/modules/` - one file per resource, registered in `src/app.js`.
- `npm test` runs the tests (`node:test`, no dependencies).

State lives in `deps.db`, time comes from `deps.clock`.
