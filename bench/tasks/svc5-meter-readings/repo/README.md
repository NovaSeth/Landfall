# meter-readings

Electricity meter readings: customers and meter readers send readings, billing fetches consumption.

The module is moving off the old stack (a hand-rolled router, error-first callbacks, the callback file layer)
onto the project's app interface and the project's file store. The data directory and its file format stay as
they are.

- `docs/spec.md`: what the module does and the file format. The three clients depend on it exactly.
- `docs/app.md`, `src/app.js`: the app interface routes are registered on.
- `docs/files.md`, `src/files.js`: the file store.
- `src/auth.js`: tokens of customers and staff.
- `src/server.js`: `createServer({ files, auth, clock, logger })`.
- `src/readings.js`: the module on the new stack (to be written).
- `src/legacy/`: the old implementation, kept until the cut-over.

`npm test` runs the tests (Node's built-in runner, no dependencies).

## Conventions

- All data lives in the data directory behind `deps.files`; nothing is global to the process.
- Time comes from `deps.clock`, never from `Date.now()`.
