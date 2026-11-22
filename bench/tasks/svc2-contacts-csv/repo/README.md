# contacts

Contact import and export for our sales teams, as a small HTTP service. What it does is specified in `docs/spec.md`.

- `src/server.js` - `createServer(deps)` returns an `http.Server`; the caller decides when to listen. Every
  dependency (store, API keys, clock, id generator, logger, configuration) is injected; see the spec.
- `src/store.js` - `createStore()`: the in-memory contact store. It has the interface of the document database
  used in production (asynchronous, returns copies, keeps documents by id).
- `src/api-keys.js` - `createApiKeys()`: issues API keys and tells which user and team own a key.
- `npm test` runs the tests (Node's built-in runner, no dependencies).

## Conventions

- State lives in the injected store; nothing is global to the process.
- Time comes from `deps.clock`, never from `Date.now()`, and ids from `deps.ids`, so tests can fix both.
