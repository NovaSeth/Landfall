# promotions

Discount coupons for the shop, as an HTTP API. The contract is `docs/spec.md`.

We are moving every module off the old stack in `legacy/` (a hand-rolled router with callback handlers, an
in-process map as storage, and two listeners: one public for the storefront, one on the office network for the back
office) onto the new one in `src/`:

- `src/kit.js` - the app kit: routes with async handlers, JSON bodies, responses as plain objects.
- `src/db.js` - the document store, with the interface of the database client used in production (asynchronous,
  copies in and out). Several instances of the service share one database.
- `src/api-keys.js` - bearer tokens with their user and role.
- `src/server.js` - `createServer(deps)`: one listener for every route, behind the public load balancer.

The coupons module is the next one to move: `legacy/coupons.js` becomes `src/coupons.js`. Once it is done the
legacy files are deleted.

`npm test` runs the tests (Node's built-in runner, no dependencies).

## Conventions

- State lives in the injected `db`; nothing is global to the process.
- Time comes from `deps.clock`, never from `Date.now()`, so tests can freeze it.
