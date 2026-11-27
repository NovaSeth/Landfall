# procure

The purchasing API shared by several organisations: suppliers, requisitions and their approval. What it does is
specified in `docs/spec.md`.

- `src/app.js` - `createApp(deps)` returns an `http.Server`; every dependency is injected (see the spec).
- `src/http.js` - errors, JSON bodies, the router. `src/validate.js` - input checks. `src/pagination.js` - cursors.
- `src/db.js` - the in-memory document store with the production client's interface (asynchronous, copies).
- `src/auth.js` - bearer tokens.
- `src/modules/` - one file per resource, registered in `src/app.js`.
- `npm test` runs the tests (Node's built-in runner, no dependencies).

## House rules

- State lives in the injected `db`; nothing is kept in module-level variables.
- Time comes from `deps.clock`, never from `Date.now()`.
- New modules follow the conventions in `docs/spec.md`; if you need to bend one, write down why.
