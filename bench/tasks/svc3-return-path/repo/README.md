# team-wiki

The team wiki: server-rendered pages anyone can read and search, and signed-in colleagues can edit. What it does is
specified in `docs/spec.md`.

- `src/server.js` - `createServer(deps)` returns an `http.Server`; the caller decides when to listen. Every
  dependency (store, users, clock, logger, configuration) is injected; see the spec.
- `src/store.js` - `createStore()`: pages and sessions, with the interface of the database client used in production
  (asynchronous, returns copies).
- `src/users.js` - `createUsers()`: accounts with scrypt password hashes.
- `src/return-path.js` - where sign-in, sign-out and the language switch send the user afterwards.
- `npm test` runs the tests (Node's built-in runner, no dependencies).

## Conventions

- State lives in the injected store; nothing is global to the process.
- Time comes from `deps.clock`, never from `Date.now()`.
