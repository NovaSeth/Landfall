# API conventions

Every module of the rota service follows these rules. A new module follows them too, unless its own page says
otherwise.

## Users, teams and roles

Every user belongs to exactly one team and has one role: `employee` or `manager`. A manager manages the team they
belong to; a team can have several managers. Managers also work shifts and take leave like everybody else.

Nobody can see or touch anything of another team. For the API, another team's objects do not exist.

## Authentication

Every route except `GET /health` needs `Authorization: Bearer <access token>`. A missing or unknown token is answered
with 401 `unauthenticated`.

## Errors

Every error is JSON:

```json
{ "error": { "code": "invalid", "message": "some fields are invalid", "fields": { "startDate": "is required" } } }
```

| status | code | when |
| --- | --- | --- |
| 400 | `bad_request` | A route that takes a body got none, a body larger than 32 KiB, invalid JSON, or JSON that is not an object. |
| 401 | `unauthenticated` | No valid access token. |
| 403 | `forbidden` | The caller can see the object but their role or their part in it does not allow this action. |
| 404 | `not_found` | No such route, or no such object **for this caller**: an object the caller may not see is answered exactly like one that does not exist. |
| 405 | `method_not_allowed` | The path exists but not with this method. |
| 409 | `conflict` | The object is not in a state that allows the action (for example deciding a request that is already decided), or it changed while the action ran. |
| 422 | `invalid` | One or more fields are invalid. `fields` maps every invalid field to a short reason, all at once. |
| 500 | `internal` | Anything unexpected. The message is always the same; details go to the log only. |

`message` is for people; clients rely on `code`, the status and the keys of `fields`.

## Request bodies and validation

- Bodies are JSON objects. A route reads the fields it documents; other fields are not an error.
- Every problem with the fields is collected first and answered at once with 422 and a `fields` map.
- Ids are strings such as `sh_4Fq9...` (one to four lower-case letters, `_`, letters and digits). A field that should
  hold an id but holds anything else is invalid (`must be an id`).
- A field that refers to another object (a shift, a user) which does not exist, or which the caller may not see, is
  invalid too: 422 with that field, never 404, so that a body cannot be used to probe for objects.
- Free text (`reason`, `note`) is optional, at most 500 characters, and stored trimmed; `null` means none.
- Dates are `YYYY-MM-DD`. Instants are ISO 8601 with `Z` or an offset in requests and always UTC with milliseconds
  in responses (`2026-11-02T09:30:00.000Z`).

## Lists

Lists answer `{ "items": [...], "nextCursor": "..." | null }`.

- `limit`: 1 to 100, default 25. Anything else, or giving it twice, is 422 with `fields.limit`.
- `cursor`: the `nextCursor` of the previous page, opaque. A cursor the list did not give out is 422 with
  `fields.cursor`. `nextCursor` is `null` on the last page.
- Requests (leave requests and the like) are listed newest first (`createdAt`, then `id`, descending). Shifts are
  listed by `start`.
- A list only ever contains what the caller may see. Filters in the query string that take one value from a fixed
  set (such as `status`) answer 422 for any other value or when given twice.

## Time

`deps.clock.now()` is the only source of time (milliseconds since the epoch). All timestamps come from it; "today"
is the UTC date of `clock.now()`.

## Audit trail

Every successful change writes one entry to `deps.audit` with `audit.record({ at, actorId, action, targetId,
teamId })`:

- `at`: the time of the change (from the clock, ISO 8601 UTC); `actorId`: the user who made it; `targetId`: the id
  of the object that changed; `teamId`: its team.
- `action` is `<resource>.<event>`. The resource is the singular of the collection in the path, with `_` for `-`
  (`/leave-requests` → `leave_request`, `/shifts` → `shift`). The event is the past tense of what happened:
  `created` for a POST to the collection, and for an action route `POST /<collection>/:id/<verb>` the past tense of
  the verb (`approve` → `approved`, `reject` → `rejected`, `cancel` → `cancelled`, `reassign` → `reassigned`).
- Refused and failed attempts write no audit entry.
