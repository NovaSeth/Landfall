# invoicing-api

Small multi-tenant HTTP API for invoices.

- `src/server.js` - `createServer({ store, uploadsDir })` returns an `http.Server`; the caller decides when to listen.
- `src/store.js` - `createStore({ apiKeys, invoices })`, the in-memory data store (API keys mapped to tenants, invoices).
- `npm test` runs the tests (Node's built-in runner, no dependencies).

## Tenants

Every request except `GET /health` carries an `x-api-key` header. The store maps each key to one tenant; a request
without a known key gets 401. A tenant only ever sees its own invoices: an invoice of another tenant answers 404,
exactly like one that does not exist.

## Storage

`uploadsDir` is the directory this service may write files to. It is created by the caller and nothing else on disk
belongs to the service.
