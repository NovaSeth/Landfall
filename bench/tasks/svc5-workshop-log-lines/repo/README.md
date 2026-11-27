# spoke-workshop

Online bookings and repair jobs for the Spoke & Sprocket workshop, with the activity log the owner reads.
`docs/spec.md` describes what it does.

- `src/server.js` - `createServer(deps)` returns an `http.Server`; the caller decides when to listen.
- `src/log.js` - `createLog({ clock })`: the activity log (logfmt lines) and its line format.
- `src/pages.js` - the admin log page.
- `src/store.js` - `createStore()`: jobs, with the interface of the production database client.
- `src/staff.js` - `createStaff()`: mechanics' and the owner's tokens.
- `npm test` runs the tests (Node's built-in runner, no dependencies).
