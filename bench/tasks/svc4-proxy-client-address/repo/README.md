# library-desk

The online desk of the city library: card sign-in, recent sign-ins, catalogue search, holds, and the staff holds
queue. What it does is specified in `docs/spec.md`.

- `src/server.js` - `createServer(deps)` returns an `http.Server`; the caller decides when to listen.
- `src/store.js` - `createStore()`: in memory, with the interface of the production database client.
- `src/patrons.js` - `createPatrons()`: card numbers and PIN hashes (scrypt).
- `src/staff-keys.js` - `createStaffKeys()`: API keys for branch staff.
- `src/limits.js` - sliding-window counters for the sign-in and search limits.
- `src/net.js` - IP address and CIDR range helpers.
- `npm test` runs the tests (Node's built-in runner, no dependencies).

## Deployment

Production runs behind the load balancer (10.0.4.0/24); the Northside and Harbour branches also have their own
proxy (10.8.0.2, 10.9.0.2) in front of it. `config.trustedProxies` is set to those, and `config.staffNetworks` to the
branch staff networks.

## Conventions

- State lives in the injected store; time comes from `deps.clock`.
