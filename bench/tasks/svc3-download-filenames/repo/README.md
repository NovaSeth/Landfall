# project-files

Project documents: projects, file uploads and downloads, previews, JSON export and a CSV file list. What it does is
specified in `docs/spec.md`.

- `src/server.js` - `createServer(deps)` returns an `http.Server`; the caller decides when to listen. Every
  dependency (store, API keys, clock, logger) is injected; see the spec.
- `src/store.js` - `createStore()`: projects and files, with the interface of the database client used in production
  (asynchronous, returns copies).
- `src/disposition.js` - the `Content-Disposition` header of downloads.
- `src/api-keys.js` - `createApiKeys()`: API keys and the user each one belongs to.
- `npm test` runs the tests (Node's built-in runner, no dependencies).

## Conventions

- State lives in the injected store; nothing is global to the process.
- Time comes from `deps.clock`, never from `Date.now()`.
