# carenote: specification

carenote is the practice API used by the staff of several small clinics: reception registers patients and books
appointments, clinicians see patients and keep clinical notes. Each clinic sees only its own patients.

## Running the service

`createApp(deps)` in `src/app.js` returns an `http.Server`; the caller decides when to listen.

| dependency | what it is |
| --- | --- |
| `db` | `createDb()` from `src/db.js`: asynchronous tables (see the comment at the top of the file). |
| `sessions` | `createSessions()` from `src/auth.js`. `sessions.resolve(token)` returns `{ id, clinicId, role }` or `null`. |
| `clock` | `clock.now()`: milliseconds since the epoch. Every timestamp comes from it. |
| `accessLog` | `accessLog.record(entry)`: the record of who accessed which patient's data (may return a promise). See *Access log*. |
| `mailer` | `mailer.send({ to, subject, text })` sends a plain-text e-mail and resolves when the mail server accepted it; it rejects when the mail could not be sent. Used so far only by the reminder job, not by the API. |
| `logger` | `logger.info/warn/error(message, fields)`: the operational log, shipped to the hosting provider's log service and kept for 90 days. Optional. |

## Conventions

**Staff and roles.** Every route except `GET /health` needs `Authorization: Bearer <token>` (otherwise 401). A token
belongs to one member of staff of one clinic, with the role `clinician` or `reception`.

**Clinics.** Staff only see the patients of their own clinic and everything attached to them. A patient (or an
appointment, ...) of another clinic does not exist for them: 404 for a path, and for an id in a body the same error
as for an id that does not exist.

**Clinical fields** are for clinicians only. For reception they are left out of every answer (an appointment's
`clinicalNote`), and reception may not write them (403). Clinical text is at most 4000 characters.

**Bodies** are JSON objects; anything else is 400 `malformed`. Action routes (`.../cancel`) take an optional body.

**Errors** are `{ "error": "<code>", "message": "..." }` with these codes: 400 `invalid` (with
`fields: { "<field>": "<what is wrong>" }` listing every invalid field), 400 `malformed`, 401 `unauthorized`,
403 `forbidden`, 404 `not_found`, 409 `conflict` (not possible in the current status). Nothing is stored when a request
is refused.

**Lists** take `?limit=` (1 to 100, default 50) and `?offset=` (default 0) and answer `{ "results": [...], "total" }`,
newest first (by `createdAt`). Bad values are 400 `invalid` on the parameter.

**Timestamps** are ISO 8601 in UTC from the clock. Dates are `YYYY-MM-DD`.

**Access log.** Every time staff read, create or change a patient's data, the service records
`accessLog.record({ at, userId, clinicId, action, resource, id, patientId })`: `action` is `read`, `list`, `create` or
`update`; `resource` the kind of thing (`patient`, `appointment`); `id` its id (`null` for a list); `patientId` the
patient it belongs to. Refused requests are not recorded.

**Operational log.** Modules log what happened with `logger.info('<resource>.<event>', { id, patientId })`.

## Patients

`{ id, name, dateOfBirth, phone, createdAt }`. `POST /patients` (any role) with `{ name, dateOfBirth, phone? }` → 201;
`GET /patients/:id` → 200. Names are 1 to 120 letters, spaces, apostrophes, hyphens and periods.

## Provider directory

Specialists outside the clinics, shared by every clinic, maintained by the operators in the `providers` table:
`{ id, name, specialty, email, active }`. `GET /providers?specialty=` lists the active ones as
`{ id, name, specialty, email }`. Inactive providers are kept for history only.

## Appointments

```
{ id, patientId, clinicianId, startsAt, durationMin, clinicalNote, status, createdBy, createdAt }
```

| route | who | what |
| --- | --- | --- |
| `POST /appointments` | any role | body `{ patientId, clinicianId, startsAt, durationMin, clinicalNote? }` → 201, `status: "booked"` |
| `GET /appointments/:id` | any role | 200 the appointment |
| `GET /patients/:id/appointments` | any role | the patient's appointments, as a list |
| `PATCH /appointments/:id/note` | clinician | body `{ clinicalNote }` → 200 |
| `POST /appointments/:id/cancel` | any role | booked → cancelled; 409 otherwise |

`startsAt` is a future date and time with a time zone, `durationMin` 5 to 240 in steps of 5, `clinicalNote` text of
at most 4000 characters (`""` when not given). `createdBy` is the id of the member of staff who booked it.

## `GET /health`

No token. 200 `{ "ok": true }`.
