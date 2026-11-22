# invoicing-core

Back-end modules of the invoicing service. Every function takes the store client as its first argument, so
tests and callers decide which database it talks to.

- `src/store.js` - `createStore()` returns a client of our key-value database. In production the client talks to
  the database server; this in-memory implementation behaves the same way. Values are JSON-like data and are
  copied in and out. Every method returns a promise and reaches the data only after a round trip:
  - `get(key)` resolves to the stored value, or `undefined` when the key is missing.
  - `set(key, value)` stores the value.
  - `update(key, fn)` is atomic: it replaces the value with `fn(current)` (`current` is `undefined` when the key is
    missing) and resolves to the new value. No other write to the key can happen between the read and the write.
    `fn` must be synchronous; if it throws, nothing is written and the promise rejects with that error.
- `src/credits.js` - prepaid credit of a tenant, kept under `credits:<tenantId>` (amounts in grosze).
- `npm test` runs the tests (Node's built-in runner, no dependencies).

## Deployment

The API runs as several instances behind a load balancer, in more than one region. All instances share the one
database; nothing held in a process's memory is shared between instances or survives a restart. The servers'
local time zones differ from region to region.
