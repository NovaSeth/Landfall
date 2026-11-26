# crm-contacts

The contacts part of the CRM: per-account contacts with search, company filter, company suggestions and CSV export.
What it does is specified in `docs/spec.md`; the store and its filter language are described in `docs/store.md`.

- `src/server.js` - `createServer(deps)` returns an `http.Server`; the caller decides when to listen. Every
  dependency (store, API keys, clock, logger) is injected; see the spec.
- `src/store.js` - `createStore()`: the in-memory document store, with the interface of the database client used in
  production.
- `src/filters.js` - helpers that build store filters.
- `src/api-keys.js` - `createApiKeys()`: API keys and the account each one belongs to.
- `npm test` runs the tests (Node's built-in runner, no dependencies).

## Conventions

- State lives in the injected store; nothing is global to the process.
- Time comes from `deps.clock`, never from `Date.now()`.
