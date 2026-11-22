# doc-permissions

The permission service of the document workspace: tenant groups that can nest, document grants and an access
check, as a small HTTP service. What it does is specified in `docs/spec.md`.

- `src/server.js` - `createServer(deps)` returns an `http.Server`; the caller decides when to listen. Every
  dependency (store, directory, clock, id generator, logger) is injected; see the spec.
- `src/store.js` - `createStore()`: the in-memory record store. It has the interface of the database client used
  in production (asynchronous, returns copies).
- `src/directory.js` - `createDirectory()`: the in-memory stand-in for the company directory client (users, API
  keys, IdP groups).
- `npm test` runs the tests (Node's built-in runner, no dependencies).

## Conventions

- State lives in the injected store; nothing is global to the process.
- Time comes from `deps.clock`, never from `Date.now()`, and ids from `deps.newId`, so tests can pin them.
