# lost-property

Northline Rail's lost-property register: a JSON API for the office tool at the stations. `docs/spec.md` describes
what it does.

- `src/server.js` - `createServer(deps)` returns an `http.Server`; the caller decides when to listen.
- `src/query.js` - query string parsing for the routes.
- `src/guard.js` - the checks every search runs before it touches the store (scope, paging, retention).
- `src/items.js` - matching, ordering and CSV.
- `src/store.js` - `createStore(items)`: the item store, with the interface of the production database client.
- `src/staff.js` - `createStaff()`: tokens of station staff and supervisors.
- `npm test` runs the tests (Node's built-in runner, no dependencies).
