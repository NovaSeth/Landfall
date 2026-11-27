# feature-flags

Feature flags for our product teams: the admin UI manages flags per project, and the SDKs in the apps ask which
flags are on for a user.

The module is moving off the old stack (a hand-rolled router, error-first callbacks, one JSON blob per project in
the old key-value layer) onto the project's app interface and the document store.

- `docs/spec.md`: what the module does. The admin UI and the SDKs depend on it exactly.
- `docs/app.md`, `src/app.js`: the app interface routes are registered on.
- `docs/store.md`, `src/store.js`: the document store (in-memory here, same interface as the production client).
- `src/auth.js`: admin UI tokens and SDK keys.
- `src/server.js`: `createServer({ store, auth, clock, logger })`.
- `src/flags.js`: the module on the new stack (to be written).
- `src/legacy/`: the old implementation, kept until the cut-over.

`npm test` runs the tests (Node's built-in runner, no dependencies). Node 22 or newer (`zlib.crc32`).

## Conventions

- State lives in the injected store; nothing is global to the process.
- Time comes from `deps.clock`, never from `Date.now()`.
