# meetups

The events board of our community group: events, an event page, a calendar feed, RSVPs with confirmation and
reminder mails. What it does is specified in `docs/spec.md`.

- `src/server.js` - `createServer(deps)` returns an `http.Server`; the caller decides when to listen.
- `src/store.js` - `createStore()`: events and RSVPs, in memory, with the interface of the production database client.
- `src/organisers.js` - `createOrganisers()`: organisers' API keys.
- `src/text.js` - helpers for user text.
- `src/ics.js` - the iCalendar writer.
- `npm test` runs the tests (Node's built-in runner, no dependencies).

## Conventions

- State lives in the injected store; time comes from `deps.clock`; mail goes through `deps.mailer`.
