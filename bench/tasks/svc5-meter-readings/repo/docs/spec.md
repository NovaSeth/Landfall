# Meter readings: specification

Electricity meter readings for the utility's customers. Three clients use the module:

- the **customer app** (customer tokens): a customer sends the reading of a meter on their account and looks at
  their meter's history;
- the **meter readers' handhelds** (staff tokens, role `reader`): readers send the readings of their route,
  usually in one go at the end of the day;
- the **billing system** (staff tokens, role `billing`): it fetches the consumption of an account for the billing
  months.

All three were written against the legacy module (`src/legacy/readings.js`) and are not changing. Everything
below, odd parts included, is what they rely on. Where the legacy code and this document disagree, this document
is the contract.

## Running

`createServer(deps)` in `src/server.js` returns an `http.Server`. `deps`:

| dependency | what it is |
| --- | --- |
| `files` | The project's file store, `createFileStore(root)` from `src/files.js` (docs/files.md), on the data directory. |
| `auth` | `createAuth()` from `src/auth.js`. The app (docs/app.md) puts `auth.identify(token)` in `ctx.user`. |
| `clock` | `clock.now()` is the current time in ms since the epoch. |
| `logger` | `logger.info/warn/error(message, fields)`. Optional. |

There is one instance of the service. The legacy module and the port work on **the same data directory and the
same file format**. The files are the data, and they are not migrated.

## Callers

`auth.identify(token)` gives `{ kind: 'customer', id: 'c-17', account: 'A-100' }`,
`{ kind: 'staff', id: 'r-7', role: 'reader' }`, `{ kind: 'staff', id: 'b-1', role: 'billing' }`, or `null`.

## Files

Meter ids are 8 digits (`"40012345"`). Account ids are `A-` and 3 to 6 digits (`"A-100"`). Provisioning (another
service) creates these files in the data directory. The module never creates them; it only adds readings to meter
files.

`accounts/<account>.json`:

```json
{ "account": "A-100", "meters": ["40012345", "40012346"] }
```

`meters/<meter>.json`:

```json
{
  "meter": "40012345",
  "account": "A-100",
  "readings": [
    { "value": "12345.6", "kwh": null, "takenAt": "2026-01-31T09:12:00.000Z", "source": "reader", "by": "r-7", "gps": "52.2297,21.0122" },
    { "value": "12500.0", "kwh": "154.4", "takenAt": "2026-02-28T17:40:03.000Z", "source": "customer", "by": null, "gps": null }
  ]
}
```

Readings are in the order they were added, which is also `takenAt` order. `value` is the meter's register in kWh
with exactly one decimal, as a string. `kwh` is the consumption since the previous reading, as a string with one
decimal (`null` for a meter's first reading). `source` is `"reader"` or `"customer"`: who took the reading. Billing
treats readers' readings as actual and customers' as estimates. `by` is the reader's staff id (`null` for
customers), and `gps` the position the handheld sent (`null` when none). The file is written as
`JSON.stringify(doc)`.

## Values and consumption

A reading's value comes as a JSON number or as a string of 1 to 5 digits, optionally followed by `.` and one or
more digits (`"12345"`, `"12345.6"`, `"0.75"`). No sign, exponent, spaces or other characters; numbers follow
the same rule in their JavaScript `String()` form. It is **rounded half up to one decimal** (`"0.75"` → `"0.8"`,
`"1.249"` → `"1.2"`, `12.05` → `"12.1"`), and the rounded value must be at most `99999.9`.

Consumption is the value minus the previous reading's value. Meters have five digits before the decimal point and
**roll over** after 99999.9. When a value is lower than the previous one by more than 90000.0, the meter has rolled
over and the consumption is `value + 100000.0 − previous` (previous 99950.0, value 00012.3 → `"62.3"`). Any other
lower value is refused. Work in tenths of a kWh (integers): floating-point sums of tenths do not come out exact.

## Conventions

- Errors are `{ "error": "<CODE>" }` with the status and code given below.
- Without a valid token every route answers 401 `{ "error": "UNAUTHENTICATED" }`, before anything else.
- A body that is missing or not valid JSON counts as a body of the wrong shape.

## Routes

### `POST /meters/:meter/readings`

For customers and readers. Billing gets 403 `FORBIDDEN`. Body `{ "value": ..., "takenAt": "...", "gps": "..." }`:

- `value`: required, see above.
- `takenAt` (readers only): ISO 8601 time the reading was taken, because handhelds upload at the end of the day.
  Without it, or for customers (a `takenAt` from a customer is ignored), it is the time of the request.
- `gps` (readers only): a string of at most 40 characters, stored as sent; otherwise `null`. Ignored for customers.

In this order:

1. 404 `NO_SUCH_METER` when there is no such meter.
2. 400 `BAD_READING` when the body is not an object, `value` breaks the rules above, `takenAt` is not a valid date
   or is later than now, or `gps` is not a string of at most 40 characters.
3. 409 `OUT_OF_ORDER` when `takenAt` is earlier than the meter's latest reading.
4. 409 `READING_BACKWARDS` when the value is lower than the latest reading's and it is not a rollover.

Otherwise the reading is appended to the meter's file, with `takenAt` written by `Date.prototype.toISOString`.
Answer 201 `{ "meter", "value", "kwh", "takenAt", "source" }` once the file is written: a handheld deletes a
reading as soon as it is answered 201, and billing may fetch consumption right after.

### `GET /meters/:meter/readings?limit=12`

200 `{ "meter", "account", "readings": [ { "value", "kwh", "takenAt", "source" }, ... ] }` with the latest
`limit` readings, **newest first**. `limit` defaults to 12. In this order: 404 `NO_SUCH_METER`; 400 `BAD_LIMIT`
when `limit` is given and is not an integer from 1 to 100; 403 `FORBIDDEN` when the caller is a customer and the
meter is not on their account.

### `GET /accounts/:account/consumption?from=2026-01&to=2026-03`

For billing. 400 `BAD_PERIOD` when `from` or `to` is not `YYYY-MM` or `from` is after `to`; 404
`NO_SUCH_ACCOUNT`. 200:

```json
{ "account": "A-100", "from": "2026-01", "to": "2026-03",
  "meters": [ { "meter": "40012345", "kwh": "154.4" }, { "meter": "40012346", "kwh": "0.0" } ],
  "total": "154.4" }
```

For every meter of the account (in the order of the account file), `kwh` is the sum of the `kwh` of its readings
whose `takenAt` falls in the months from `from` to `to` (UTC, both included). A `null` counts as 0. `total` is the
sum over the meters. All of them are strings with one decimal.

### `GET /health`

200 `{ "ok": true }` (already in `src/server.js`).
