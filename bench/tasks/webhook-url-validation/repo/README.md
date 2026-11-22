# billing-webhooks

Small HTTP service where customers register webhooks for their invoice events.

- `src/server.js` - `createServer({ store })` returns an `http.Server`; the caller decides when to listen.
  - `POST /customers/:customerId/webhooks` with a JSON body `{ "url": "..." }` answers `201` with `{ "webhook": { "id", "url" } }`, or `400` with `{ "error": "..." }`.
  - `GET /customers/:customerId/webhooks` answers `200` with `{ "webhooks": [{ "id", "url" }, ...] }`.
- `src/webhooks.js` - registration and listing logic, independent of HTTP.
- `src/store.js` - `createMemoryStore()`, the in-memory store used by the server and the tests.
- `src/deliver.js` - `deliverEvent(webhook, event, { fetch })` POSTs an event to a registered webhook.

`npm test` runs the tests (Node's built-in runner, no dependencies).
