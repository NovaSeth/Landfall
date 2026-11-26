# rota

The staff rota for our shops: who works which shift, and who is on leave. A small HTTP service, Node only, no
dependencies.

- `src/app.js`: `createApp(deps)` returns an `http.Server`; the caller decides when to listen.
- `src/http.js`: errors, JSON bodies, the router and cursor pagination, shared by every module.
- `src/validate.js`: field validation helpers.
- `src/shifts.js`, `src/leave-requests.js`: the modules. `src/shift-swaps.js` is mounted but empty.
- `src/store.js`: `createStore()`, the in-memory document store with the interface of the production database client.
- `src/directory.js`: `createDirectory(users)`, the staff directory (users, roles, teams, access tokens).
- `src/audit.js`: `createAuditLog()`, the audit trail.
- `docs/conventions.md`: how every module behaves (errors, validation, lists, roles, audit). Read it first.
- `docs/shifts.md`, `docs/leave-requests.md`: the modules.
- `npm test` runs the tests (Node's built-in runner).

## Dependencies of `createApp`

| dependency | what it is |
| --- | --- |
| `store` | `createStore()`. All data lives there; nothing is kept in the process, because production runs several processes. |
| `directory` | `createDirectory(users)`. `userForToken(token)` and `get(userId)` return `{ id, name, role, teamId }` or `null`. |
| `audit` | `createAuditLog()`. `record(entry)`; see the audit trail in `docs/conventions.md`. |
| `clock` | `clock.now()`: milliseconds since the epoch. The only source of time. |
| `logger` | `info`, `warn`, `error` (message, fields). Optional; silent by default. |
