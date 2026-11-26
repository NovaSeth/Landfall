# Timesheets: specification

Employees record the hours they worked, per day and project, in a weekly timesheet. They submit it at the end of the
week, and their manager approves it or returns it with a reason. People in HR approve timesheets too, for example
while a manager is away. Payroll pays approved hours.

The timesheet page, the manager app and the payroll export were built against the old module
(`src/legacy/timesheets.js`). They rely on everything below, including the parts that look odd. This document
describes that behaviour. None of it may change in the port.

## Running the service

`createServer(deps)` in `src/server.js` returns an `http.Server` and mounts the routes with
`registerTimesheets(router, deps)` from `src/timesheets.js`.

| dependency | what it is |
| --- | --- |
| `store` | `createStore()` from `src/store.js`. All timesheets live in it (collections of your choice). |
| `users` | `createUsers()` from `src/users.js`. The router turns `Authorization: Bearer <token>` into `ctx.user` (`{ id, name, admin }`). Users with `admin: true` work in HR. |
| `org` | `createOrg()` from `src/org.js`, the HR system's org chart: `org.managerOf(userId)` is a person's manager (or `null`), `org.reportsOf(managerId)` their direct reports. |
| `clock` | `clock.now()`: the current time in milliseconds since the epoch. |
| `logger` | `{ info, warn, error }`, optional. |

The service runs as a single process.

## Weeks, days and hours

- A **week** is named by the date of its Monday, `YYYY-MM-DD` (`2026-03-02`). In URLs, a value that is not a real
  date in that form answers 400 `BAD_INPUT`. A real date that is not a Monday answers **400 `NOT_A_MONDAY`**.
- An entry's **day** is a date of that week, Monday to Sunday.
- **Hours** are a JSON number greater than 0 and at most 24, checked as sent, then **rounded half-up to a quarter
  hour**: 7.3 becomes 7.25, 7.375 becomes 7.5, 0.125 becomes 0.25. A value that rounds to 0 (below 0.125) is
  refused with 400 `BAD_INPUT`.
- A **project** is 1 to 40 characters: ASCII letters (`A-Z`, `a-z`) and digits, with words separated by a single space or hyphen
  (`Website relaunch`, `ACME-2026`). It may not start with a space or hyphen or contain two in a row, but **one
  trailing space or hyphen is accepted** (`Support-`). The time-tracking export has always sent such names.

## Timesheets

```json
{ "employee": "user-ana", "week": "2026-03-02", "status": "submitted",
  "entries": [ { "id": 1, "day": "2026-03-02", "hours": 7.5, "project": "Website relaunch" } ],
  "total_hours": "7.50", "note": "Short week", "submittedAt": "2026-03-06T16:00:00.000Z",
  "approvedBy": null, "approvedAt": null, "returnReason": null }
```

- Every person has one timesheet per week. A week nobody has written to reads as an empty `draft` with no entries,
  `total_hours` `"0.00"` and `null` in the other fields.
- `entries` are ordered by `day`, then by `id`. Entry ids are 1, 2, 3, ... per timesheet and are never reused.
- **`total_hours` is a string with two decimals** (`"37.50"`), the sum of the entries. The payroll export parses it
  as text.
- `status` goes `draft` → `submitted` → `approved`, or `submitted` → `returned` → (edited) → `submitted` again.
  `submittedAt` and `approvedAt` are ISO 8601 times from the clock. `approvedBy` is the id of whoever approved.
  `returnReason` is set when the sheet is returned and cleared when it is submitted again.
- A sheet can be edited (entries added or removed) while it is `draft` or `returned`. Editing a `submitted` or
  `approved` sheet answers **423 `LOCKED`**.

## Conventions

- Bodies are JSON. Errors are `{ "error": { "code": "<CODE>", "message": "<text for people>" } }` with the status
  and code below. Clients act on the status and code. The message is free text.
- Every route answers 401 `UNAUTHENTICATED` without a valid token.
- The router (`src/router.js`) answers by itself for unknown routes, bodies that are not JSON and bodies over 16 KiB.

## Routes for one's own timesheets

### `GET /timesheets/:week`

200 with the signed-in person's timesheet for that week.

### `POST /timesheets/:week/entries`

Body `{ "day": "2026-03-03", "hours": 7.3, "project": "Website relaunch" }`. **201** with the whole timesheet,
including the new entry with its rounded hours. 400 `BAD_INPUT` for an invalid day, hours or project, and 423
`LOCKED` as above.

### `DELETE /timesheets/:week/entries/:entryId`

200 with the timesheet without that entry. 404 `NOT_FOUND` when the sheet has no such entry, and 423 `LOCKED` as
above.

### `POST /timesheets/:week/submit`

Optional body `{ "note": "Short week" }`, a note for the approver of at most 200 characters (400 `BAD_INPUT`
otherwise). 200 with the timesheet, now `submitted`.

- 422 `EMPTY_SHEET` when the sheet has no entries.
- 423 `LOCKED` when it is already `submitted` or `approved`.

## Routes for approvers

Someone may approve a person's timesheets when they are that person's manager (`org.managerOf(person)` is their
id) or work in HR (`admin: true`).

### `GET /approvals`

The submitted timesheets this person may approve: `200 { "approvals": [ { "employee", "week", "total_hours",
"submittedAt" }, ... ] }`, ordered by `week`, then by `employee`. Anyone else gets an empty list.

### `GET /team/:employee/timesheets/:week`

200 with that person's timesheet. 403 `FORBIDDEN` for someone who may not approve it.

### `POST /team/:employee/timesheets/:week/approve`

No body. 200 with the timesheet, now `approved`, with `approvedBy` and `approvedAt`.

### `POST /team/:employee/timesheets/:week/return`

Body `{ "reason": "Tuesday is missing" }`, 1 to 200 characters (400 `BAD_INPUT` otherwise). 200 with the timesheet,
now `returned`, with `returnReason`.

For both: 403 `FORBIDDEN` for someone who may not approve it, and **409 `NOT_SUBMITTED`** when the sheet is not
`submitted` (also when nobody has written to it).

### `GET /health`

200 `{ "ok": true }`. Already in `src/server.js`.
