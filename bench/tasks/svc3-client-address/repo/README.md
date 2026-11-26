# member-accounts

The account service of the members' portal: sign-up, sign-in with throttling, sessions, password reset and the audit
log. What it does is specified in `docs/spec.md`.

- `src/server.js` - `createServer(deps)` returns an `http.Server`; the caller decides when to listen. Every
  dependency (store, clock, mailer, audit log, logger, configuration) is injected; see the spec.
- `src/store.js` - `createStore()`: the in-memory store, with the interface of the database client used in
  production (asynchronous, returns copies).
- `src/passwords.js` - scrypt password hashing.
- `src/client-address.js` - the client address of a request.
- `npm test` runs the tests (Node's built-in runner, no dependencies).

## Conventions

- State lives in the injected store; nothing is global to the process.
- Time comes from `deps.clock`, never from `Date.now()`, so tests can freeze it.
- Mail goes through `deps.mailer`, audit entries through `deps.audit`; tests pass fakes.
