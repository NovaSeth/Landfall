# patient-portal

The Riverside clinic's patient portal API. Node only, no dependencies.

- `src/app.js`: `createApp(deps)` returns an `http.Server`; the caller decides when to listen.
- `src/web.js`: errors, bodies, routing, pages of lists, the `html` tag for printable pages.
- `src/care.js`: the care relationship and the access log. `src/fields.js`: field rules.
- `src/appointments.js`: appointments. `src/results.js` is mounted and empty.
- `src/store.js`: `createStore()`, the document store with the production client's interface (asynchronous, copies).
- `src/people.js`: `createPeople(list)` (accounts and tokens) and `createAccessLog()`.
- `docs/conventions.md` first, then `docs/appointments.md`.
- `npm test` runs the tests.

## `createApp` dependencies

| dependency | what |
| --- | --- |
| `store` | `createStore()`: `insert`, `get`, `find`, `update` (with `expect`), `batch`. |
| `people` | `createPeople(...)`: `forToken(token)`, `get(id)` → `{ id, name, role }` or `null`. |
| `accessLog` | `createAccessLog()`: `record(entry)`, `entries()`. |
| `clock` | `clock.now()`, milliseconds since the epoch. |
| `logger` | `info`, `warn`, `error` (message, fields). Optional. |
