# threads

The API behind our community forum app: boards, threads, replies, the member directory. What it does is specified in
`docs/spec.md`.

- `src/server.js` - `createServer(deps)` returns an `http.Server`; the caller decides when to listen.
- `src/paging.js` - "load more" paging for every list.
- `src/store.js` - `createStore()`: the in-memory store with the interface of the production database client.
- `src/members.js` - members and sign-in tokens.
- `npm test` runs the tests (Node's built-in runner, no dependencies).

## Conventions

- State lives in the injected store; time comes from `deps.clock`.
