# clubhouse

The members' forum of our choir association: handles, sign-in, posts with @mentions, direct messages, an inbox.
What it does is specified in `docs/spec.md`.

- `src/server.js` - `createServer(deps)` returns an `http.Server`; the caller decides when to listen.
- `src/store.js` - `createStore()`: in memory, with the interface of the production database client.
- `src/handles.js` - handle rules and lookup keys.
- `src/passwords.js` - password hashing (scrypt).
- `src/migrations.js` - data migrations, run once per database before the first request is answered.
- `npm test` runs the tests (Node's built-in runner, no dependencies).

## Conventions

- State lives in the injected store; time comes from `deps.clock`.
- The production database has about 1,400 members. When stored data has to change, add a migration.
