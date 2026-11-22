# billing-portal

Small HTTP service that serves customers' invoices from disk.

- `src/server.js` - `createServer({ storageDir })` returns an `http.Server`; the caller decides when to listen.
- `src/storage.js` - reads the storage directory (`<storageDir>/<customerId>/<file>.pdf`).
- `npm test` runs the tests (Node's built-in runner, no dependencies).
