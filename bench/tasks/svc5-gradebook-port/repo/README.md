# gradebook

Scores, comments and report cards for the school. `docs/api.md` is the contract the mark sheet, the parent app and
the school information system are built against.

## Layout

- `src/server.js`: `createServer(deps)` returns an `http.Server`; the caller decides when to listen.
- `src/app.js`: the project's HTTP layer (routes, JSON bodies, replies). New code is written against it.
- `src/html.js`: the page layout (`page({ title, body })`) and `escapeHtml`.
- `src/store.js`: `createStore()`, the gradebook store. It has the interface of the database client used in
  production: asynchronous, one round trip per call, returns copies.
- `src/auth.js`: `createAuth()`, which issues bearer tokens and tells which principal a token belongs to.
- `legacy/`: the gradebook as it ran on the old gateway (hand-rolled router, callback db, template engine). It is
  being retired.
- `npm test` runs the tests (Node's built-in runner, no dependencies).

## Dependencies of `createServer`

| dep | what it is |
| --- | --- |
| `store` | `createStore()` from `src/store.js`. All class and pupil data lives there. |
| `auth` | `createAuth()` from `src/auth.js`. `auth.identify(token)` gives the principal or `null`. |
| `clock` | `clock.now()` gives the current time in milliseconds since the epoch. |
| `logger` | `logger.info(message, fields)`, `logger.warn(...)`, `logger.error(...)`. Optional; silent by default. |

## Conventions

- State lives in the injected store; nothing is kept in module globals.
- Time comes from `deps.clock`, never from `Date.now()` or `new Date()`.
