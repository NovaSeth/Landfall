# accounts-admin

The staff back end for user accounts: sign-in, the user's own profile, and the admin area where support and admins
look accounts up, reset passwords, change roles and suspend accounts. What it does is specified in `docs/spec.md`.

- `src/server.js` - `createServer(deps)` returns an `http.Server`; the caller decides when to listen. Every
  dependency (store, password hasher, clock, logger) is injected; see the spec.
- `src/store.js` - `createStore()`: the in-memory store of users and sessions. It has the interface of the database
  client used in production (asynchronous, returns copies).
- `src/hasher.js` - `createHasher()`: the production password hasher (salted scrypt).
- `npm test` runs the tests (Node's built-in runner, no dependencies).

## Conventions

- State lives in the injected store; nothing is global to the process.
- Time comes from `deps.clock`, never from `Date.now()`, so tests can freeze it.
- Tests pass a fast fake hasher instead of scrypt.
