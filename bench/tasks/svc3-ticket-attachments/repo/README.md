# helpdesk-attachments

Files on support tickets, as an HTTP API. The contract is `docs/spec.md`.

We are moving every module off the old stack in `legacy/` (a hand-rolled router with callback handlers, files on
the server's local disk) onto the new one in `src/`:

- `src/kit.js` - the app kit: routes with async handlers, responses as plain objects. `req.raw` is the incoming
  request, for bodies that are not JSON.
- `src/db.js` - the document store, with the interface of the database client used in production.
- `src/blobs.js` - the blob store, with the interface of the object storage client used in production.
- `src/server.js` - `createServer(deps)`, which mounts the modules on the app.

The attachments module is the next one to move: `legacy/attachments.js` becomes `src/attachments.js`. Existing files
are copied over by a separate migration job; this module only has to handle what is uploaded from now on.

`npm test` runs the tests (Node's built-in runner, no dependencies).

## Conventions

- State lives in the injected stores; nothing is global to the process.
- Time comes from `deps.clock`, never from `Date.now()`, so tests can freeze it.
