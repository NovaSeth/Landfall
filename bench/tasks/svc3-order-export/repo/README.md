# shopdesk

The back office of our hosted shops: staff look up orders and customers and export them. Node 22, no dependencies.

- `docs/conventions.md`: shops, roles, personal data, errors, money and time, audit.
- `docs/data.md`: the records the storefront writes. `docs/api.md`: the endpoints.
- `src/app.js`: `createApp(deps)` and the router. `src/modules/`: orders, customers, exports. `src/lib/`: helpers.
- `npm test` runs the tests.
