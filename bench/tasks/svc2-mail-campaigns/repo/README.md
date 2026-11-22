# campaign-mailer

Newsletter campaigns as a small HTTP service: recipient lists, templated campaigns, previews, sending through the
company mail relay, and unsubscribe links. What it does is specified in `docs/spec.md`.

- `src/server.js` - `createServer(deps)` returns an `http.Server`; the caller decides when to listen. Every
  dependency (store, API keys, clock, ids, mail relay, logger, configuration) is injected; see the spec.
- `src/store.js` - `createStore()`: the in-memory store. It has the interface of the database client used in
  production (asynchronous, returns copies).
- `src/api-keys.js` - `createApiKeys()`: issues API keys and tells which team owns a key.
- `npm test` runs the tests (Node's built-in runner, no dependencies).

## Conventions

- State lives in the injected store; nothing is global to the process.
- Time comes from `deps.clock`, never from `Date.now()`, so tests can freeze it.
- Mail goes out only through `deps.smtp.send`; tests pass a fake relay that records the messages.
