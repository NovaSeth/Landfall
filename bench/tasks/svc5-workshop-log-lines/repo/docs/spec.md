# spoke-workshop: specification

The booking and job service of Spoke & Sprocket, a bicycle repair workshop. Customers book a repair online; the
mechanics move each job through its statuses and add comments; the owner reads the activity log to see who did
what, and settles disputes with it ("I paid on Tuesday", "nobody told me it was ready").

## Running the service

`createServer(deps)` in `src/server.js` returns an `http.Server`; the caller decides when to listen.

| dependency | what it is |
| --- | --- |
| `store` | `createStore()` from `src/store.js`: jobs. Asynchronous, returns copies. |
| `staff` | `createStaff()` from `src/staff.js`. `staff.lookup(token)` returns `{ id, role }` (`role` is `mechanic` or `owner`) or `null`. |
| `clock` | `clock.now()`: the current time in milliseconds since the epoch. |
| `log` | `createLog({ clock })` from `src/log.js`: the activity log (see below). Optional; the server creates one when it is missing. |

## Signing in

Staff routes need `Authorization: Bearer <token>` with a token `staff.lookup` knows; otherwise they answer 401 and
the attempt is logged (event `auth.failed`). The routes under `/admin` are for the owner; a mechanic gets 403.

## Jobs

A job is `{ "job", "name", "phone", "bike", "date", "note", "status", "comments" }`: `job` is a number given by the
service (the first is 1001), `status` is one of `booked`, `in-progress`, `ready`, `paid`, `collected`, and `comments`
is a list of `{ "by", "text", "at" }` (`at` in ISO 8601 from the clock).

Names, bikes, notes and comments are free text: any characters are accepted, as long as the length fits (customers
write in many languages; notes and comments often have several lines).

## Routes

### `POST /bookings` (public)

Body (JSON, at most 16 KiB) `{ "name", "phone", "bike", "date", "note" }`:

- `name`: 1 to 80 characters. `bike`: 1 to 80 characters. `note`: at most 1000 characters, optional (empty).
- `phone`: 5 to 20 characters of digits, spaces, `+`, `-`, `(` and `)`.
- `date`: the day the customer brings the bike in, `YYYY-MM-DD`, a real calendar date.

201 `{ "job": <number> }`, and the job is stored with status `booked` and no comments. 400 when the body or a field is
invalid.

### `GET /jobs` (mechanic or owner)

200 with every job, ordered by `job`.

### `GET /jobs/:job` (mechanic or owner)

200 with the job, or 404.

### `PATCH /jobs/:job` (mechanic or owner)

Body `{ "status", "comment" }`, both optional but not both missing. `status` is one of the statuses; `comment` is 1 to
1000 characters. 200 with the updated job (a comment is appended to `comments` with the user's id). 400 for an invalid
body, 404 when there is no such job.

### `GET /admin/log` (owner)

200 `text/html; charset=utf-8`: the activity log as a page, one `<li>` per line of the log, oldest first.

### `GET /admin/log.txt` (owner)

200 `text/plain; charset=utf-8`: the activity log as text, every line ending with `\n`.

### `GET /health`

200 `{ "ok": true }`.

Any other route answers 404. Errors are `{ "error": "<message>" }`.

## The activity log

The log has one line per event, oldest first. A line is in logfmt: `key=value` pairs separated by single spaces,
always starting with `ts` (the time from the clock, ISO 8601), `level` (`info` or `warn`) and `event`. A value
made only of ASCII letters, digits and the characters `.-_:/@+` is written as it is; any other value (including an
empty one) is written in double quotes. The owner reads
the log on the admin page, downloads it into a spreadsheet, and feeds it to the accounting tool, which reads
logfmt.

| event | level | fields after `event`, in this order | when |
| --- | --- | --- | --- |
| `booking.created` | info | `job`, `name`, `bike`, `date`, `note` | a booking was stored |
| `job.status` | info | `job`, `status`, `by` | a job's status was changed (`by`: the user id) |
| `job.comment` | info | `job`, `by`, `text` | a comment was added |
| `auth.failed` | warn | `path` | a staff route was called without a valid token (`path`: the path, without the query) |

A `PATCH` that changes the status and adds a comment logs `job.status` first, then `job.comment`.
