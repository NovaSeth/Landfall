# short-links

Short links with link previews, as a small HTTP service. What it does is specified in `docs/spec.md`.

- `src/server.js` - `createServer(deps)` returns an `http.Server`; the caller decides when to listen. Every
  dependency (store, API keys, clock, page fetcher, DNS resolver, logger, configuration) is injected; see the spec.
- `src/store.js` - `createStore()`: the in-memory link store. It has the interface of the database client used in
  production (asynchronous, returns copies).
- `src/api-keys.js` - `createApiKeys()`: issues API keys and tells which user owns a key.
- `npm test` runs the tests (Node's built-in runner, no dependencies).

## Conventions

- State lives in the injected store; nothing is global to the process.
- Time comes from `deps.clock`, never from `Date.now()`, so tests can freeze it.
- Outbound HTTP goes through `deps.fetchPage` and DNS through `deps.resolve`; tests pass fakes.
