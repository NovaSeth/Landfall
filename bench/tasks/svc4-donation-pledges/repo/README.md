# giving

Donations for our charity's campaigns. A small HTTP service, Node only, no dependencies.

- `src/app.js`: `createApp(deps)` returns an `http.Server`; the caller decides when to listen.
- `src/http.js`: problem details, bodies, routing, pagination. `src/money.js`: amounts.
- `src/campaigns.js` (public pages), `src/donations.js` (one-off gifts). `src/pledges.js` is mounted and empty.
- `src/store.js`: `createStore()`, the in-memory document store with the production client's interface.
- `src/people.js`: `createPeople(list)` (accounts and tokens) and `createCampaigns(list)` (campaigns from the CMS).
- `docs/conventions.md` first; then `docs/campaigns.md`, `docs/donations.md`, `docs/payments.md`.
- `npm test` runs the tests.

## `createApp` dependencies

| dependency | what |
| --- | --- |
| `store` | `createStore()`: `insert`, `get`, `find`, `update` (with `expect`), `batch`. |
| `people` | `createPeople(...)`: `forToken(token)`, `get(id)` give `{ id, name, email, role }` or `null`. |
| `campaigns` | `createCampaigns(...)`: `get(id)`. |
| `payments` | The payment provider client (docs/payments.md). |
| `clock` | `clock.now()`, milliseconds since the epoch. |
| `logger` | `info`, `warn`, `error` (message, fields). Shipped to the log service, readable by the whole IT team. |
