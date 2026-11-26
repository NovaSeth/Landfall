# Conventions

The patient portal of the Riverside clinic. Every module behaves as described here; new modules too, unless their
page says otherwise.

## People

Everybody signs in with `Authorization: Bearer <token>`; without a valid token every route except `GET /health` is
401. A person is a `patient` or a `clinician`.

## Care relationship

Patient data is shown only to the people who need it:

- a patient sees their own records;
- a clinician sees the records of the patients they care for: patients who have, or had, an appointment with them
  (any status).

Anybody else gets 404 for a record, exactly as if it did not exist, and never finds it in a list. `src/care.js`
implements this (`caresFor`, `mayAccessPatient`, `requirePatientAccess`). An action that the caller's role does not
allow on a record they can see is 403.

## Access log

Every read and every change of patient data writes one entry to `deps.accessLog`, allowed or denied:

```json
{ "at": "2026-11-02T09:30:00.000Z", "actor_id": "usr_dr_hale", "action": "read", "resource": "appointment",
  "resource_id": "apt_…", "patient_id": "usr_ada", "outcome": "allowed" }
```

- `action`: `read` for every GET (one entry per record returned by a list), `create` for a POST that creates, and for
  other routes the verb of the route (`cancel`, …).
- `resource`: the kind of record in snake_case singular (`appointment`).
- `outcome`: `allowed`, or `denied` when the caller was refused. A request for an id that does not exist writes
  nothing.
- Entries hold ids only, never clinical content.

## Errors

`{ "error": "<code>", "message": "…", "fields": { … } }`

| status | error | when |
| --- | --- | --- |
| 400 | `bad_body` | The body is missing, larger than 32 KiB, not JSON or not an object. |
| 400 | `validation_error` | Invalid fields; `fields` names every one with a short reason. |
| 401 | `unauthenticated` | No valid token. |
| 403 | `forbidden` | The role does not allow the action. |
| 404 | `not_found` | No such route or record, or one the caller may not see. |
| 409 | `conflict` | The record's status does not allow the action. |
| 500 | `server_error` | Anything unexpected; no details. |

## Values

Text fields are trimmed; an empty text is treated as missing. Timestamps are ISO 8601 UTC with milliseconds from
`deps.clock`. Ids look like `apt_3f…` (a short prefix, `_`, letters and digits).

## Lists

`limit` (1 to 100, default 50) and `offset` (from 0). The answer is `{ "results": [...], "count": 12, "next":
"/appointments?limit=50&offset=50" }` with `next` null on the last page; newest first. Invalid values are 400
`validation_error` naming the parameter.

## Responses and pages

JSON responses and printable pages carry `Cache-Control: no-store`. Printable pages are HTML built with the `html`
template tag of `src/web.js` and sent by returning `['page', title, markup]` from a handler.
