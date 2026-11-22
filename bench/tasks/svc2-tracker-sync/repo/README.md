# issue-mirror

A searchable copy of one project's issues from the vendor's tracker, as a small HTTP service. What it does is
specified in `docs/spec.md`.

- `src/server.js` - `createServer(deps)` returns an `http.Server`; the caller decides when to listen. Every
  dependency (store, API keys, tracker settings, httpGet, sleep, clock, logger) is injected; see the spec.
- `src/store.js` - `createStore()`: the in-memory issue store. It has the interface of the database client used in
  production (asynchronous, returns copies).
- `src/api-keys.js` - `createApiKeys()`: issues API keys and tells whose key it is and whether it is an admin's.
- `src/http-get.js` - the `httpGet` used in production.
- `npm test` runs the tests (Node's built-in runner, no dependencies).

## Conventions

- State lives in the injected store; nothing is global to the process.
- Time comes from `deps.clock`, never from `Date.now()`, and waiting goes through `deps.sleep`, so tests can
  control both.
- Every request to the tracker goes through `deps.httpGet`; tests pass a fake.
