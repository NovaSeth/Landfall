# timesheets

Weekly timesheets with manager approval, as a small HTTP service. `docs/spec.md` specifies what it does.

We are moving every module from the old stack (hand-rolled routing on `node:http`, the callback sheet table) to
the new one:

- `src/router.js`: `createRouter()`. Handlers are async functions `(ctx) => ({ status, body | text, headers })`.
  The router reads JSON bodies, decodes path parameters, resolves the bearer token to `ctx.user` and turns thrown
  errors into a generic 500.
- `src/store.js`: `createStore()`. An asynchronous document store with the interface of the production database
  client (collections, `insert`/`get`/`find`/`update`/`remove`, copies in and out, no transactions).
- `src/users.js`: `createUsers()`, the user directory behind bearer tokens.
- `src/org.js`: `createOrg()`, the client of the HR system's org chart.
- `src/server.js`: `createServer(deps)` wires the router, the store and the modules together.

`src/legacy/` holds the old timesheets module. It stays until the switch, and nothing new should depend on it.

`npm test` runs the tests (Node's built-in runner, no dependencies).

## Conventions

- State lives in the injected store; nothing is global to the process.
- Time comes from `deps.clock`, never from `Date.now()`.
