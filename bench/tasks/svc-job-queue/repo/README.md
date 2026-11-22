# jobqueue

A small in-process job queue for our Node services: handlers per job type, retries with backoff, a dead-letter list,
and a JSON state file so that jobs survive a restart. The full behaviour is in `docs/spec.md`.

- `src/queue.js` - `createQueue(options)`; the interface is fixed, the implementation is still to be written.
- `src/clock.js` - `realClock` (the default) and `createManualClock()` for tests that drive time by hand.
- `npm test` runs the tests (Node's built-in runner, Node 22 or newer, no dependencies).
