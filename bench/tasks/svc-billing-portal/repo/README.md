# billing-portal

Back end of the billing portal: tenant companies keep their customers here, issue VAT invoices in PLN, print and
export them, and the payment provider tells us through a webhook when invoices are paid.

The behaviour is specified in [docs/spec.md](docs/spec.md).

- `src/server.js` - `createServer({ store, tenants, clock, config, logger })` returns an `http.Server`; the caller
  decides when to listen.
- `src/http.js` - small request and response helpers.
- `src/store.js` - in-memory implementation of the store interface (the production one talks to the database).
- `src/tenants.js` - maps API keys to tenants.

`npm test` runs the tests (Node's built-in runner, Node 22 or newer, no dependencies).
