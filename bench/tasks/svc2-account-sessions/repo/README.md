# accounts

The account service of the web app, as a small HTTP service: registration, sign-in with a session cookie, password
change and reset, and an admin console. What it does is specified in `docs/spec.md`.

- `src/server.js` - `createServer(deps)` returns an `http.Server`; the caller decides when to listen. Every
  dependency (store, mailer, clock, logger, configuration) is injected; see the spec.
- `src/store.js` - `createStore()`: the in-memory data store. It has the interface of the database client used in
  production (named tables, asynchronous, returns copies).
- `npm test` runs the tests (Node's built-in runner, no dependencies).

## Conventions

- State lives in the injected store; nothing is global to the process.
- Time comes from `deps.clock`, never from `Date.now()`, so tests can move it.
- Email goes out through `deps.mailer`; tests pass a fake that records what was sent.
