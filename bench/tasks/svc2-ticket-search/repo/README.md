# help-desk-search

Support tickets for several companies, with search, as a small HTTP service. What it does is specified in
`docs/spec.md`.

- `src/server.js` - `createServer(deps)` returns an `http.Server`; the caller decides when to listen. Every
  dependency (store, API keys, clock, id generator, logger) is injected; see the spec.
- `src/store.js` - `createStore()`: the in-memory ticket store. It has the interface of the database client used in
  production (asynchronous, returns copies).
- `src/api-keys.js` - `createApiKeys()`: issues API keys and tells who a key belongs to.
- `npm test` runs the tests (Node's built-in runner, no dependencies).

## Conventions

- Ticket data lives in the injected store; nothing is global to the process.
- Time comes from `deps.clock`, never from `Date.now()`, and ticket ids from `deps.ids`, so tests can pin both.
