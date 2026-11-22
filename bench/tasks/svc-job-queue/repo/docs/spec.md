# jobqueue — specification

`jobqueue` is a small in-process job queue for our Node services. A service registers one handler per job type,
enqueues jobs, and the queue runs them in the background, retries failures and keeps its state in a JSON file so that
jobs survive a restart of the process.

Typical jobs: sending e-mails (welcome mails, password-reset links), delivering webhooks to customers, generating
invoice PDFs. Payloads therefore regularly carry personal data and credentials such as password-reset tokens or a
customer's webhook signing secret.

Expect queues of tens of thousands of jobs; bursts of 20 000 small jobs enqueued at once are normal.

## Creating a queue

```js
const { createQueue } = require('./src/queue.js');

const queue = createQueue({
  file: '/var/lib/billing/jobs.json',
  handlers: {
    'send-email': async (payload, job) => { /* ... */ },
    'deliver-webhook': async (payload, job) => { /* ... */ },
  },
  concurrency: 4,
});
```

`createQueue(options)` returns the queue object described below. Options:

| option            | default          | meaning |
|-------------------|------------------|---------|
| `file`            | (required)       | Path of the state file. Its directory exists; the file itself may not exist yet. |
| `handlers`        | (required)       | Object mapping each job type to its handler function. |
| `concurrency`     | `1`              | Maximum number of handlers running at the same time. |
| `maxAttempts`     | `3`              | Maximum number of attempts per job, the first one included. |
| `retryDelayMs`    | `1000`           | Delay before the first retry. |
| `maxRetryDelayMs` | `60000`          | Upper bound for the delay before any retry. |
| `jobTimeoutMs`    | `30000`          | Time an attempt may take. |
| `clock`           | real time        | `{ now(), setTimeout(fn, ms), clearTimeout(handle) }`, see below. |
| `logger`          | `console`        | `{ info(message, fields), warn(message, fields), error(message, fields) }`. |

`createQueue` reads the state file, when it exists, before it returns: jobs saved by an earlier process are part of
the queue from the start. If the file does not exist, the queue starts empty.

### Clock

The queue takes all time from `clock`: `clock.now()` returns the current time in milliseconds, and every wait
(retry delays, job timeouts) is a timer set with `clock.setTimeout(fn, ms)` and cancelled with
`clock.clearTimeout(handle)`. The queue never reads `Date.now()` and never uses the global timer functions directly, so
tests can drive time with a manual clock (`src/clock.js` has one). The default clock is `realClock` from
`src/clock.js`.

## Jobs

A job has an `id` (a string chosen by the queue, unique within the queue), a `type` (one of the handler names), a
`payload` (any JSON value), a `status` and the number of `attempts` made so far.

Statuses:

- `pending` — waiting to run: either ready now, or waiting for its retry delay to pass;
- `running` — its handler is running;
- `completed` — its handler finished successfully;
- `dead` — it failed `maxAttempts` times and moved to the dead-letter list.

Completed and dead jobs stay in the queue (and in the file); that is what keeps idempotency keys working.

## Queue object

### `enqueue(type, payload, { idempotencyKey } = {})` → `Promise<job>`

Adds a job and resolves with its public view once the job is saved in the state file:

```js
{ id: 'j1', type: 'send-email', status: 'pending', attempts: 0, idempotencyKey: 'welcome-42' }
```

(`idempotencyKey` is `null` when none was given.)

- `type` must be one of the job types in `handlers`; any other type is rejected with a `TypeError` and nothing is added.
- `payload` is any JSON value; its JSON serialization may be at most 64 KiB (65 536 bytes of UTF-8). A larger or
  non-serializable payload is rejected (`RangeError` or `TypeError`) and nothing is added.
- `idempotencyKey`, when given, is a non-empty string chosen by the caller, for example a request id from a client.
  If a job with the same key already exists in the queue (in any status, also one saved by an earlier process),
  `enqueue` adds nothing and resolves with the existing job's current view.

`enqueue` may be called whether or not the queue is started; jobs wait until `start()`.

### `start()`

Starts processing. Calling it while the queue is already started has no effect.

### `stop()` → `Promise<void>`

Stops processing: no new attempt starts after `stop()` is called. The promise resolves when no handler is running any
more and the state file holds the final state, so a new queue created on the same file continues exactly where this
one stopped. After `stop()` the queue can be started again.

### `stats()` → `{ pending, running, completed, dead, total }`

Counts of the jobs in each status. `total` is the number of jobs in the queue.

### `deadLetters()` → `Array<{ id, type, payload, attempts, error }>`

The dead jobs, in the order in which they died. `error` is a string describing the last failure (for an `Error` its
message).

### `onIdle()` → `Promise<void>`

Resolves as soon as no handler is running and no job is ready to run. Jobs that wait for a retry delay do not keep the
queue busy. On a queue that is not started, it resolves when no handler is running.

## Running jobs

- Ready jobs start in the order in which they became ready; at most `concurrency` handlers run at the same time.
- A handler is called as `handler(payload, { id, type, attempt })`, where `attempt` is 1 for the first attempt.
  It may return a value or a promise; the value is ignored.
- An attempt succeeds when the handler returns, or its promise resolves. The job becomes `completed`.
- An attempt fails when the handler throws, its promise rejects, or it has not finished within `jobTimeoutMs` of the
  start of the attempt.
- After a failed attempt the job waits and is tried again. The delay before the retry that follows the n-th failed
  attempt is `retryDelayMs × 2^(n−1)`, but never more than `maxRetryDelayMs`. With the defaults: 1 s, 2 s, 4 s, …,
  at most 60 s.
- When the `maxAttempts`-th attempt fails, the job becomes `dead` and is appended to the dead-letter list.

## Restarts

All state lives in the state file, one JSON document whose layout is internal to the queue. When a queue is created on
an existing file:

- pending jobs keep their attempts and their retry time;
- completed and dead jobs keep their status and are never run again; their idempotency keys still apply;
- a job that was `running` when the previous process ended without `stop()` is `pending` again and runs again.
