# proofs

Client proofing galleries for photographers: signed, expiring links to view, download and pick favourite photos.
What it does is specified in `docs/spec.md`.

- `src/server.js` - `createServer(deps)` returns an `http.Server`; the caller decides when to listen.
- `src/links.js` - signing and checking client links.
- `src/store.js` - `createStore()`: the in-memory store with the interface of the production database client.
- `src/photographers.js` - photographers' API keys.
- `npm test` runs the tests (Node's built-in runner, no dependencies).

## Conventions

- State lives in the injected store; time comes from `deps.clock`.
- The signing key is `config.linkSecret`; it is never part of a response.
