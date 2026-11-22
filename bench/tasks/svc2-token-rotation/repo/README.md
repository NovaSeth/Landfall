# mobile-auth

Sign-in for the mobile app (access and refresh tokens) and the projects API behind it, as a small HTTP service.
What it does is specified in `docs/spec.md`.

- `src/server.js` - `createServer(deps)` returns an `http.Server`; the caller decides when to listen. Every
  dependency (store, user directory, clock, id generator, logger, configuration) is injected; see the spec.
- `src/store.js` - `createStore()`: the in-memory store. It has the interface of the database client used in
  production (asynchronous, returns copies).
- `src/users.js` - `createUsers(list)`: the user directory. Its interface belongs to the accounts team; do not change it.
- `npm test` runs the tests (Node's built-in runner, no dependencies).

## Conventions

- State lives in the injected store; nothing is global to the process.
- Time comes from `deps.clock`, never from `Date.now()`, so tests can move it.
- No dependencies: `node:crypto` has everything the tokens need.
