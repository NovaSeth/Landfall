# signin-service

Passwordless sign-in for the customer portal: users get a sign-in link by e-mail, open it and are signed in; they can
also move their account to a new address. The specification is in `docs/spec.md`.

- `src/server.js` - `createServer({ store, mailer, clock, logger, config })` returns an `http.Server`; the caller decides
  when to listen. Every dependency is injected, so tests pass fakes (a mailer that collects messages, a frozen clock, a
  logger that collects lines).
- `src/store.js` - `createStore()`, the in-memory account store the back office seeds.
- `npm test` runs the tests (Node's built-in runner, Node 22 or newer, no dependencies).
