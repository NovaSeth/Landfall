# shared-bills

The backend of our flat-share app: households, bills, payments and balances. What it does is specified in
`docs/spec.md`.

- `src/server.js` - `createServer(deps)` returns an `http.Server`; the caller decides when to listen.
- `src/money.js` - amounts: parsing, formatting, even splits.
- `src/store.js` - `createStore()`: the in-memory store with the interface of the production database client
  (asynchronous, returns copies).
- `src/users.js` - `createUsers()`: sign-in tokens.
- `npm test` runs the tests (Node's built-in runner, no dependencies).

## Conventions

- State lives in the injected store; nothing is global to the process.
- Time comes from `deps.clock`, never from `Date.now()`.
