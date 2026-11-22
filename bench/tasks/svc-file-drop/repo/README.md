# file-drop

A personal file store with share links. Users upload files over HTTP, list and download them, and hand out
links that let anyone download one file without an account until the link expires.

The behaviour is specified in [docs/spec.md](docs/spec.md).

## Layout

- `src/server.js` - `createServer({ storageDir, store, clock, users })` returns an `http.Server`; the caller decides
  when to listen. Every dependency is passed in:
  - `storageDir` - an existing directory that holds the uploaded bytes; the service keeps them nowhere else.
  - `store` - the metadata database, `createMemoryStore()` from `src/store.js` (or anything with the same async API).
  - `clock` - `clock.now()` returns milliseconds since the epoch; handlers take time only from it, so tests can move
    time forward.
  - `users` - `createUsers([...])` from `src/users.js`; maps an API key to a user.
- `src/store.js` - in-memory stand-in for the metadata database. All methods are async; records are copied in and out.
- `src/users.js` - the users and their API keys.

## Tests

`npm test` runs the tests with Node's built-in runner (Node 22 or newer, no dependencies).
