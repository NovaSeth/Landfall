# greenhouse-monitor

Sensor readings and alert rules for the nursery's greenhouses. The API is in `docs/api.md`, rules and their
conditions in `docs/rules.md`, and the rules every change keeps in `docs/conventions.md`.

## Running it

`createApp(deps)` in `src/app.js` returns an `http.Server`; the caller decides when to listen. Every dependency is
injected:

| dependency | what it is |
| --- | --- |
| `store` | `createStore()` from `src/store.js`: asynchronous, returns copies, like the database client in production. Greenhouses are set up with `store.putGreenhouse({ id, name, growers })`. |
| `keys` | `createKeys()` from `src/keys.js`: `issue(id, 'grower')` or `issue(id, 'sensor', greenhouseId)` hands out a key, `lookup(key)` gives `{ id, role, greenhouse }` or `null`. |
| `clock` | `{ now() }`: the current time in milliseconds. |
| `notifier` | `{ async send(userId, text) }`: delivers an alert to a grower (push message in production). |
| `logger` | `{ info, warn, error }`, each `(event, fields)`. Optional. |

## Layout

```
src/app.js            HTTP: routing, authentication, validation, error answers
src/http.js           reading JSON bodies, writing JSON answers
src/validate.js       the shared validator; src/schemas.js holds rules shared by route modules
src/errors.js         fail(code, message, details) and the error codes
src/routes/           the route table, one module per area, listed in routes/index.js
src/services/         business rules; conditions.js decides what a rule matches; the only code that uses the store
src/store.js, keys.js
test/                 node:test tests, one file per route module
scripts/lint.js       the project's lint
```

## Contributing

CI runs two commands on every change and merges only when both pass:

- `npm test`: the tests in `test/` (Node's built-in runner, no dependencies).
- `npm run lint`: `scripts/lint.js`, which checks the conventions in `docs/conventions.md` that are marked [lint].

Run both before you hand a change over. A change adds tests for what it adds, and the docs describe it.
