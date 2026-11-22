# team-notes

A notes service for small teams: people sign up, get a workspace, add their colleagues and write notes that they
share with each other. The web app talks to it over JSON. The behaviour is specified in [docs/spec.md](docs/spec.md).

## Layout

- `src/server.js` - `createServer(deps)` returns an `http.Server` that is not listening yet; the caller decides when
  and where to listen. Every dependency is passed in (see the spec), nothing is global to the process.
- `src/store.js` - `createStore()`, the in-memory document store the service keeps its data in.
- `src/passwords.js` - `createPasswords({ N })`, salted scrypt password hashing. Tests pass a small `N` to stay fast.
- `test/` - tests, run with Node's built-in runner.

## Running the tests

```sh
npm test
```

Node 22 or newer, no dependencies.
