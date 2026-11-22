# webhooks

Outbound webhooks for the invoicing app: tenants register endpoints, the app emits events, and the dispatcher
delivers them as signed HTTP requests with retries and a delivery log. What it does is specified in `docs/spec.md`.

- `src/service.js` - `createService(deps)` returns `{ server, emit, runDue }`. `server` is an `http.Server` (the
  caller decides when to listen), `emit` is called by the app when something happens, and the host process calls
  `runDue` once a second. Every dependency (store, API keys, clock, outbound HTTP, DNS, logger) is injected; see
  the spec.
- `src/store.js` - `createStore()`: the in-memory record store. It has the interface of the database client used
  in production (asynchronous, returns copies, compare-and-set).
- `src/api-keys.js` - `createApiKeys()`: issues API keys and tells which user and tenant own a key.
- `npm test` runs the tests (Node's built-in runner, no dependencies).

## Conventions

- State lives in the injected store; nothing is global to the process.
- Time comes from `deps.clock`, never from `Date.now()`, so tests can move it.
- Outbound HTTP goes through `deps.sendRequest` and DNS through `deps.resolve`; tests pass fakes. The production
  wiring of both lives in the host process, not here.
