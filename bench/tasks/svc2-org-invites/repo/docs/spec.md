# workspaces: specification

Customers of our product work in organizations. A signed-in user creates an organization and becomes its owner,
invites colleagues by e-mail, and manages who is a member and with which role. An invited person receives a mail
with an invitation token; signed in with any account, they accept the invitation and join the organization.

Every organization has a plan and a seat limit: the number of members it may have. Both are set by our sales team
in the back office, which writes them straight into the store; the API only shows them.

## Running the service

`createServer(deps)` in `src/server.js` returns an `http.Server`; the caller decides when to listen.

| dependency | what it is |
| --- | --- |
| `store` | `createStore()` from `src/store.js` (see below). All data lives there. |
| `accounts` | `createAccounts()` from `src/accounts.js`. `accounts.userFor(apiKey)` returns the user `{ id, email }` that owns an API key, or `null`. |
| `mailer` | `mailer.send(message)` sends an invitation mail (see below). |
| `clock` | `clock.now()` returns the current time in milliseconds since the epoch. Every timestamp comes from it. |
| `logger` | `logger.info(message, fields)`, `logger.warn(...)`, `logger.error(...)`. Optional; silent by default. |

### `store`

Behaves like the database client used in production: every method is asynchronous and returns copies. Data is kept
in named collections (created on first use); every record has a unique string `id`.

- `insert(collection, record)` resolves to `true`, or to `false` when the collection has a record with this `id`.
- `get(collection, id)` resolves to the record or `null`.
- `find(collection, where = {})` resolves to the records whose fields equal every field of `where`, in insertion order.
- `update(collection, id, changes)` sets the given fields (never `id`) and resolves to the updated record, or `null`.
- `remove(collection, id)` resolves to `true` when a record was removed, `false` when there was none.
- `transaction(fn)` calls `fn(tx)`, where `tx` has the methods above, and resolves to what `fn` resolves to.
  Transactions run one at a time: no other transaction starts until `fn` has settled. Inside `fn`, use `tx`.

Organizations are kept in the collection `orgs` as `{ id, name, plan, seatLimit, createdAt }`; the back office
changes `plan` and `seatLimit` there with `update`. How members and invitations are stored is up to the service.

### `mailer.send(message)`

`message` is `{ to, orgName, role, token, expiresAt }`. The mailer renders and delivers the mail. It resolves when
the mail is queued and rejects when it cannot be.

## Conventions

- Requests and responses are JSON. Errors are `{ "error": "<message>" }` with the status codes given below.
- A route that takes a body answers 400 when the body is missing, larger than 16 KiB, not valid JSON or not an object.
- Authentication: `Authorization: Bearer <api key>`. Every route except `GET /health` answers 401 when the header is
  missing or the key is unknown.
- On the routes under `/orgs/:org`, a signed-in user who is not a member of the organization (or an organization
  that does not exist) gets 404. A member whose role is too low for the route gets 403. The role a route needs is
  given in brackets.
- Timestamps are ISO 8601 strings in UTC (`2026-11-03T09:30:00.000Z`).

## Roles

- `member`: sees the organization and its members.
- `admin`: everything a member can, plus inviting people, revoking invitations and managing the members.
- `owner`: everything an admin can, plus renaming and deleting the organization.

An organization always has at least one owner.

## Organizations

`name` is a string of 1 to 100 characters that is not only whitespace. A new organization has the plan `free` and a
seat limit of 5.

- `POST /orgs` body `{ "name" }`: 201 `{ id, name, plan, seatLimit, createdAt }`; the caller is its owner. 400 for a
  bad name.
- `GET /orgs`: 200 `[{ id, name, role }]`, the organizations the caller belongs to, in the order they joined them.
- `GET /orgs/:org` [member]: 200 `{ id, name, plan, seatLimit, createdAt }`.
- `PATCH /orgs/:org` [owner] body `{ "name" }`: 200 with the organization as above. 400 for a bad name.
- `DELETE /orgs/:org` [owner]: 204. Its members and invitations go with it.

## Members

A member is shown as `{ userId, email, role, joinedAt }`, where `email` is the address of the member's account.

- `GET /orgs/:org/members` [member]: 200, all members, sorted by `joinedAt` (oldest first).
- `PATCH /orgs/:org/members/:userId` [admin] body `{ "role" }` with `owner`, `admin` or `member`: 200 with the
  member. 400 for another role, 404 when the user is not a member, 409 when it would leave the organization
  without an owner.
- `DELETE /orgs/:org/members/:userId` [admin]: 204. 404 when the user is not a member, 409 when it would leave the
  organization without an owner.

## Invitations

An invitation is for one e-mail address and one role, `admin` or `member`. An address may be invited more than
once; every invitation is separate. Pending invitations do not take seats. An invitation expires 72 hours after it
was created; it is pending until it is accepted, revoked or expired.

`email` must be a valid e-mail address of at most 254 characters, in the usual form `name@domain`, with at least
one dot in the domain (`ana.nowak@example.com`).

- `POST /orgs/:org/invites` [admin] body `{ "email", "role" }`: the service creates the invitation with a new token
  and calls `mailer.send({ to: email, orgName, role, token, expiresAt })`, once. 201 `{ id, email, role, expiresAt }`.
  400 for a bad email or role. 502 when the mailer rejects; the invitation is then not kept.
- `GET /orgs/:org/invites` [admin]: 200 `[{ id, email, role, expiresAt }]`, the pending invitations, oldest first.
- `DELETE /orgs/:org/invites/:id` [admin]: 204; the invitation can no longer be accepted. 404 when the organization
  has no pending invitation with this id.

### `POST /invites/accept` (signed in)

Body `{ "token" }`. The caller joins the organization with the invitation's role, whatever address their account has.

- 200 `{ orgId, role }`. The invitation is used up.
- 400 when `token` is missing or not a string.
- 404 when no pending invitation has this token (unknown, already accepted, revoked, or its organization deleted).
- 410 when the invitation has expired (the clock is at or past `expiresAt`).
- 409 when the caller is already a member, or when the organization has `seatLimit` members already. Nothing
  changes and the invitation stays pending.

## `GET /health`

200 `{ "ok": true }`.
