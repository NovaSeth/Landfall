# staffdesk API: conventions

The rules every module follows. A module's own document says only what it adds.

## Running the service

`createApp(deps)` in `src/app.js` returns an `http.Server`; the caller decides when to listen.

| dependency | what it is |
| --- | --- |
| `store` | `createStore()` from `src/store.js`: the record store. Asynchronous, returns copies, every record has a `version`; `update(table, id, changes, { ifVersion })` is a compare-and-set. |
| `directory` | `createDirectory()` from `src/directory.js`: the employee directory, read-only here. `get(id)` gives `{ id, name, email, managerId, roles }`. |
| `tokens` | `createTokens()` from `src/tokens.js`: `verify(token)` gives the employee id behind a session token, or `null`. |
| `clock` | `clock.now()`: milliseconds since the epoch. Every timestamp and every "today" comes from it. |
| `logger` | `logger.info/warn/error(message, fields)`. |
| `config` | `{ timeZone }`: the company's IANA time zone, for example `Europe/Warsaw` (default `UTC`). |

Modules are in `src/modules/` and listed in `MODULES` in `src/app.js`; shared helpers are in `src/lib/`.

## Who is who

Requests carry `Authorization: Bearer <session token>`; without a valid token every endpoint except `GET /health`
answers 401.

Every employee is in the directory with their `managerId` (the manager's id, or `null` at the top) and their roles:
everyone has `employee`, some also have `hr` or `finance`. A *manager* is simply someone who is another employee's
`managerId`; there is no manager role.

Who sees a record that belongs to an employee (`lib/access.js` `canSee`): the employee, their direct manager, and
anyone with the `hr` role. To anybody else the record does not exist: reading or changing it answers **404**, and
lists leave it out.

Who decides an employee's request (`lib/access.js` `canDecide`): their direct manager; `hr` may stand in for an
absent manager. **Nobody ever decides their own request**, whatever their roles. Someone who can see a record but may
not do what they asked gets **403**.

## Requests

- Bodies are JSON objects of at most 32 KiB.
- Text is trimmed; a required text that is empty after trimming is missing. Text is at most 500 characters unless
  the module says otherwise.
- Money is in euro cents: an integer number of cents in a field ending in `Cents` (`amountCents: 1250` is 12.50 EUR).
  Never a float, never a string.
- Calendar dates are `YYYY-MM-DD`. "Today" is the date in `config.timeZone` at `clock.now()` (`lib/dates.js`
  `dateIn`), not the UTC date. Timestamps are ISO 8601 UTC (`2026-11-02T09:30:00.000Z`).
- Ids are random UUIDs.

## Errors

Errors are RFC 9457 problem details with `content-type: application/problem+json` (`lib/problems.js`):

```json
{ "type": "https://staffdesk.example/problems/validation", "title": "Your request is not valid", "status": 400,
  "errors": [{ "pointer": "/endDate", "detail": "must not be before startDate" }] }
```

| status | type (after `.../problems/`) | when |
| --- | --- | --- |
| 400 | `bad-request` | the body is missing, not JSON or not an object |
| 400 | `validation` | fields are invalid; `errors` lists every one, each with an RFC 6901 JSON Pointer into the body (`/lines/2/date`), or `?name` for a query parameter |
| 401 | `unauthenticated` | no valid session token |
| 403 | `forbidden` | you can see the record but may not do this |
| 404 | `not-found` | no such record, a record you may not see, or no such endpoint |
| 409 | `invalid-state` | the record's status does not allow this, or it was changed by someone else meanwhile |
| 500 | `internal` | anything unexpected (logged; the response says nothing more) |

## Lists

List endpoints take `?page=` (from 1) and `?pageSize=` (1 to 50, default 20) and answer

```json
{ "items": [ ... ], "page": 1, "pageSize": 20, "total": 57 }
```

newest first (`createdAt`, then `id`). An invalid `page` or `pageSize` is a 400 `validation` problem (`lib/paging.js`).

## Workflows

Requests that someone decides on move through statuses. Every status change is a compare-and-set on the record's
`version` (`store.update(..., { ifVersion })`): when two people act on the same record at the same moment, one wins
and the other gets 409 `invalid-state`. A change that the current status does not allow is 409 as well. Every change
is logged with `logger.info('<record type>.<verb>', { id, actorId })`.
