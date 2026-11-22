# form-relay

A backend for the contact forms of static websites: a form posts to `/f/:formId` and the relay sends the
submission as an e-mail to the site owner's inbox. What it does is specified in `docs/spec.md`.

- `src/server.js` - `createServer(deps)` returns an `http.Server`; the caller decides when to listen. Every
  dependency (forms, mailer, clock, ids, logger, configuration) is injected; see the spec.
- `npm test` runs the tests (Node's built-in runner, no dependencies).

## Conventions

- Nothing is global to the process: two servers created in one process share no state.
- Time comes from `deps.clock`, never from `Date.now()`, so tests can move it.
- Mail goes out only through `deps.mailer`; tests pass a fake that records the messages.
