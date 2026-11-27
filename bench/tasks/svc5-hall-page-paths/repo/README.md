# hall-site

The Upper Brook Village Hall Association's website: public pages and events, a members' area and the committee's
JSON API. `docs/spec.md` describes what it does.

- `src/server.js` - `createServer(deps)` returns an `http.Server`; the caller decides when to listen.
- `src/router.js` - the small router the server registers its routes with.
- `src/store.js` - `createStore(seed)`: events, members and minutes, with the interface of the production database
  client (asynchronous, returns copies).
- `src/sessions.js` - `createSessions()`: sessions issued by the association's sign-in service.
- `src/html.js` - HTML escaping and the page layout.
- `npm test` runs the tests (Node's built-in runner, no dependencies).

Run it locally with `node src/dev.js` (port 8080, a few sample events, and a member and an admin session printed to
the console).
