# library-loans

The loans module of the city library's lending service: checkouts, renewals, returns and notes.

We are moving every module off the old stack (a hand-rolled router, error-first callbacks, the synchronous
embedded table layer) onto the project's app interface and the asynchronous document store. Loans is next.

- `docs/spec.md`: what the loans module does. The member app and the desk terminals depend on it exactly.
- `docs/app.md`, `src/app.js`: the app interface routes are registered on.
- `docs/store.md`, `src/store.js`: the document store (in-memory here, same interface as the production client).
- `src/auth.js`: tokens of the member app and the desk terminals.
- `src/server.js`: `createServer({ store, auth, clock, logger })` wires the app and the modules.
- `src/loans.js`: the loans module on the new stack (to be written).
- `src/legacy/`: the old implementation, kept until the cut-over.

`npm test` runs the tests (Node's built-in runner, no dependencies).

## Conventions

- State lives in the injected store; nothing is global to the process.
- Time comes from `deps.clock`, never from `Date.now()`, so tests can move it.
