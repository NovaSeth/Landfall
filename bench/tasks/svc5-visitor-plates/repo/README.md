# visitor-plates

Visitor parking permits for the Zielone Wzgórze residential zone: residents register visitors' cars, officers check
plates, the admin keeps a ban list. What it does is specified in `docs/spec.md`.

- `src/server.js` - `createServer(deps)` returns an `http.Server`; the caller decides when to listen.
- `src/plates.js` - reading plates as people type them.
- `src/store.js` - `createStore()`: the in-memory store with the interface of the production database client.
- `src/accounts.js` - accounts and sign-in tokens.
- `npm test` runs the tests (Node's built-in runner, no dependencies).

## Conventions

- State lives in the injected store; time comes from `deps.clock`.
