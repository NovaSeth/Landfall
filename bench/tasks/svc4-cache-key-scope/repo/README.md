# lanes

The member portal of our swimming club: timetable, class pages, bookings, the member dashboard, language choice.
What it does is specified in `docs/spec.md`.

- `src/server.js` - `createServer(deps)` returns an `http.Server`; the caller decides when to listen.
- `src/store.js` - `createStore()`: in memory, with the interface of the production database client.
- `src/tokens.js` - `createTokens()`: portal tokens.
- `src/cache.js` - `createCache({ clock })`: the response cache.
- `src/language.js` - choosing the response language.
- `npm test` runs the tests (Node's built-in runner, no dependencies).

## Conventions

- State lives in the injected store; time comes from `deps.clock`; cached responses live in `deps.cache`.
- A CDN in front of the portal caches what the `Cache-Control` and `Vary` headers allow.
