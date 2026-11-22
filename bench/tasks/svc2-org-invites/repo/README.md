# workspaces

Organizations, roles, seat limits and e-mailed invitations, as a small HTTP service. What it does is specified in
`docs/spec.md`.

- `src/server.js` - `createServer(deps)` returns an `http.Server`; the caller decides when to listen. Every
  dependency (store, accounts, mailer, clock, logger) is injected; see the spec.
- `src/store.js` - `createStore()`: the in-memory store. It has the interface of the database client used in
  production (asynchronous, returns copies, transactions).
- `src/accounts.js` - `createAccounts()`: user accounts and their API keys.
- `src/mailer.js` - `createOutbox()`: a mailer that keeps messages in memory, for development and tests.
- `npm test` runs the tests (Node's built-in runner, no dependencies).

## Conventions

- State lives in the injected store; nothing is global to the process.
- Time comes from `deps.clock`, never from `Date.now()`, so tests can move it.
- Mail goes out through `deps.mailer`; tests pass the outbox.
