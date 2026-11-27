# parking-permits

Residents' parking permits: the call centre issues and cancels them, enforcement officers check plates from their
handhelds, and residents renew at the street kiosks.

The module is moving off the old stack (a hand-rolled router, error-first callbacks, prepared statements on the
permits SQL database) onto the project's app interface and the document database.

- `docs/spec.md`: what the module does. The three clients depend on it exactly.
- `docs/app.md`, `src/app.js`: the app interface routes are registered on.
- `docs/store.md`, `src/store.js`: the document store (in-memory here, same interface as the production client).
- `src/auth.js`: staff tokens (clerks, officers).
- `src/server.js`: `createServer({ store, auth, clock, logger })`.
- `src/permits.js`: the module on the new stack (to be written).
- `src/legacy/`: the old implementation, kept until the cut-over.

`npm test` runs the tests (Node's built-in runner, no dependencies).

## Conventions

- State lives in the injected store; nothing is global to the process.
- Time comes from `deps.clock`, never from `Date.now()`.
