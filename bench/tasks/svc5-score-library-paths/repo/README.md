# score-library

The Riverside Community Choir's sheet-music library: folder pages and downloads for singers, uploads for the
librarian. `docs/spec.md` describes what it does.

- `src/server.js` - `createServer(deps)` returns an `http.Server`; the caller decides when to listen.
- `src/library.js` - how an address maps to a file under the library root, name rules, folder listings.
- `src/pages.js` - the HTML pages.
- `src/sessions.js` - `createSessions()`: sessions issued by the choir's sign-in service.
- `npm test` runs the tests (Node's built-in runner, no dependencies).

Run it locally with `node src/dev.js <folder>` (port 8080; a singer and a librarian session are printed).
