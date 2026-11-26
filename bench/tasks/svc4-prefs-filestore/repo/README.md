# prefs

Per-user preference documents for our apps, as a small HTTP service. `docs/spec.md` specifies what it does.

We are moving every module from the old stack (hand-rolled routing on `node:http`, the callback SQL client) to the
new one:

- `src/router.js`: `createRouter()`. Handlers are async functions `(ctx) => ({ status, body | text, headers })`.
  The router reads JSON bodies, decodes path parameters, resolves the bearer token to `ctx.user` and turns thrown
  errors into a generic 500.
- `src/file-store.js`: `createFileStore({ root })`, the key-value store on the local disk that replaces the
  database for this service. The whole service shares one root directory.
- `src/users.js`: `createUsers()`, the user directory behind bearer tokens.
- `src/server.js`: `createServer(deps)` wires the router, the store and the modules together.

`src/legacy/` holds the old preferences module and its table. It stays until the switch, and nothing new should
depend on it.

`npm test` runs the tests (Node's built-in runner, no dependencies).

## Conventions

- State lives in the injected file store; nothing is global to the process.
- Time comes from `deps.clock`, never from `Date.now()`.
