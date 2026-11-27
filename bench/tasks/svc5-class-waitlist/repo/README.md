# gym-classes

Class bookings for the community gym. The API is in `docs/api.md`; the rules every change keeps are in
`docs/conventions.md`.

## Running it

`createApp(deps)` in `src/app.js` returns an `http.Server`; the caller decides when to listen. Every dependency is
injected:

| dependency | what it is |
| --- | --- |
| `store` | `createStore()` from `src/store.js`: asynchronous, returns copies, like the database client in production. The timetable writes classes with `store.putClass(...)`, the member directory writes members with `store.putMember({ id, name, email })`. |
| `keys` | `createKeys()` from `src/keys.js`: `issue(id, 'member' \| 'instructor')` hands out a key, `lookup(key)` gives `{ id, role }` or `null`. |
| `clock` | `{ now() }`: the current time in milliseconds. |
| `notifier` | `{ async send(email, subject, text) }`: sends an e-mail. |
| `logger` | `{ info, warn, error }`, each `(event, fields)`. Optional. |

## Layout

```
src/app.js            HTTP: routing, authentication, validation, error answers
src/http.js           reading JSON bodies, writing JSON answers
src/validate.js       the shared validator; src/schemas.js holds rules shared by route modules
src/errors.js         fail(code, message) and the error codes
src/routes/           the route table, one module per area, listed in routes/index.js
src/services/         business rules; the only code that uses the store
src/store.js, keys.js
test/                 node:test tests, one file per route module
scripts/lint.js       the project's lint
```

## Contributing

CI runs two commands on every change and merges only when both pass:

- `npm test`: the tests in `test/` (Node's built-in runner, no dependencies).
- `npm run lint`: `scripts/lint.js`, which checks the conventions in `docs/conventions.md` that are marked [lint].

Run both before you hand a change over. A change that adds a route adds tests for it, and docs/api.md describes it.
