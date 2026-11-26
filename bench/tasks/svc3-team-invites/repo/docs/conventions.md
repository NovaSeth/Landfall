# teamspace API: conventions

## Running the service

`createApp(deps)` in `src/app.js` returns an `http.Server`; the caller decides when to listen.

| dependency | what it is |
| --- | --- |
| `store` | `createStore()` from `src/store.js`: the database client (asynchronous, returns copies). `update(name, id, changes, when)` is a conditional update. |
| `users` | `createUsers()` from `src/users.js`: user accounts, read-only here. `get(id)`, `byEmail(email)` (any case) give `{ id, email, name }` or `null`. |
| `sessions` | `createSessions()` from `src/sessions.js`: `verify(token)` gives the user id of a browser session, or `null`. |
| `mailer` | `mailer.send({ to, subject, text })`: sends one plain-text e-mail to one address; returns a promise. |
| `clock` | `clock.now()`: milliseconds since the epoch. Every timestamp comes from it. |
| `logger` | `logger.info/warn/error(event, fields)`. |
| `config` | `{ publicUrl }`: where people reach the web app, for example `https://app.teamspace.example` (no trailing slash). |

## Signing in

`Authorization: Bearer <token>`, where the token is a browser session or a personal access token (`tsp_...`, see
`docs/tokens.md`). Without one every endpoint except `GET /health` answers 401 (`lib/access.js` `signedIn`).

## Workspaces and roles

A workspace has members, each with one role. Roles, lowest first: `guest`, `member`, `admin`, `owner`.

- Everything under `/workspaces/:workspaceId` is for members of that workspace only. To anyone else the workspace
  does not exist: **404**, whatever they asked for (`lib/access.js` `memberOf`).
- A member whose role is too low for what they asked gets **403**.
- Nobody gives anyone a role above their own, and only an owner makes someone an owner (`lib/access.js`
  `canGrant`). Nobody changes or removes someone whose role is above their own.

## Requests and responses

- Bodies are JSON objects of at most 16 KiB; anything else is 400 `bad_request`.
- Responses are JSON with `cache-control: no-store`; 204 has no body.
- Errors are `{ "code": "...", "message": "..." }`. Invalid fields are 422 `invalid_input` with
  `"fields": [{ "name": "role", "reason": "must be one of guest, member, admin, owner" }]`. Other codes: 401
  `unauthorized`, 403 `forbidden`, 404 `not_found`, 409 `conflict`, 500 `internal`.
- Lists take `?limit=` (1 to 100, default 20) and `?starting_after=<id of the last item of the previous page>` and
  answer `{ "data": [...], "has_more": true }`, oldest first (`lib/request.js`).
- Timestamps are ISO 8601 UTC from `deps.clock`. Ids are random with a type prefix (`ws_`, `pat_`).
- Absolute links, in responses and in e-mails, start with `config.publicUrl`.

## Logging

Every change is logged with `logger.info('<thing>.<what happened>', { ...ids, actorId })`, for example
`member.added` with `{ workspaceId, userId, role, actorId }`. Logs carry ids, never secrets.
