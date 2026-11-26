# accounts

Sign-in and password reset for the customer web site, as an HTTP API. The contract is `docs/spec.md`.

We are moving every module off the old stack in `legacy/` (a hand-rolled router with callback handlers, users in an
array loaded from the old user file, a callback mailer) onto the new one in `src/`:

- `src/kit.js` - the app kit: routes with async handlers, JSON bodies, responses as plain objects.
- `src/db.js` - the document store, with the interface of the database client used in production (asynchronous,
  copies in and out, query operators in filters). The users have already been migrated into the `users`
  collection.
- `src/server.js` - `createServer(deps)`, which mounts the modules on the app. The mailer is now promise-based.

The account module is the next one to move: `legacy/accounts.js` becomes `src/accounts.js`. Once it is done the
legacy files are deleted.

`npm test` runs the tests (Node's built-in runner, no dependencies).

## Conventions

- State lives in the injected `db`; nothing is global to the process. Several instances run behind the load balancer.
- Time comes from `deps.clock`, never from `Date.now()`, so tests can freeze it.
