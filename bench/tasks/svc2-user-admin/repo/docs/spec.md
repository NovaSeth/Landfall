# accounts-admin: specification

The staff side of our product's user accounts. Everyone with an account can sign in, see their profile and change
their name, language and password. Support staff look accounts up and reset forgotten passwords; admins also change
roles and suspend accounts, one at a time or in bulk (for example everyone from a customer that stopped paying).

## Running the service

`createServer(deps)` in `src/server.js` returns an `http.Server`; the caller decides when to listen. All state and
all outside effects go through `deps`:

| dependency | what it is |
| --- | --- |
| `store` | `createStore()` from `src/store.js` (see below). All account and session data lives there. |
| `hasher` | `hasher.hash(password)` resolves to a password hash (a string); `hasher.verify(password, hash)` resolves to `true` or `false`. `createHasher()` in `src/hasher.js` is the production one; tests pass a fast fake. |
| `clock` | `clock.now()` returns the current time in milliseconds since the epoch. Every timestamp comes from it. |
| `logger` | `logger.info(message, fields)`, `logger.warn(...)`, `logger.error(...)`: the service's log, which production ships to the log collector. Optional; silent by default. |

### `store`

Behaves like the database client used in production: every method is asynchronous and returns copies, so a record
read from the store is a snapshot, not a live object.

- `store.users.insert(user)` adds a user and resolves to `true`, or to `false` when the `id` or the `email` is taken.
- `store.users.get(id)` and `store.users.findByEmail(email)` resolve to the user or `null`.
- `store.users.list()` resolves to an array of all users, in the order they were inserted.
- `store.users.put(user)` replaces the whole record that has `user.id` and resolves to `true`, or `false` when there is none.
- `store.users.update(id, changes)` sets the given fields in one step and resolves to the updated user, or `null`.
- `store.sessions.insert(session)` adds a session (an object with a unique `id` and a `userId`) and resolves to `true`,
  or `false` when the `id` is taken. `store.sessions.get(id)` resolves to the session or `null`.
- `store.sessions.remove(id)` resolves to `true` when a session was removed; `store.sessions.removeForUser(userId)`
  removes every session of a user and resolves to how many there were.

### User records

| field | meaning |
| --- | --- |
| `id` | a string, assigned by the sign-up service |
| `email` | lower case, unique |
| `name` | the display name, a string |
| `locale` | the user's language, for example `en` or `pl-PL` |
| `role` | `admin`, `support` or `member` |
| `status` | `active` or `suspended` |
| `passwordHash` | from `hasher.hash` |
| `mustChangePassword` | `true` after a password reset, until the user chooses a new password |
| `createdAt`, `lastLoginAt` | ISO 8601 timestamps; `lastLoginAt` is `null` before the first sign-in |

Other parts of the product keep more fields on the same records; this service leaves them as they are.

The **user object** in responses is `{ id, email, name, locale, role, status, mustChangePassword, createdAt, lastLoginAt }`.

## Conventions

- Requests and responses are JSON. Errors are `{ "error": "<message>" }` with the status code given below.
- A body that is missing or not a JSON object answers 400; a body larger than 16 KiB answers 413 (4 MiB for
  `POST /admin/users/bulk-suspend`).
- Authentication: `Authorization: Bearer <token>`, with a token from `POST /sessions`. Every route except
  `POST /sessions` and `GET /health` answers 401 when the header is missing or the token is not a current session.
- Each route below names the roles that may use it; a signed-in user with another role gets 403. On a route with
  `:id`, an id that has no user answers 404.
- While a user's `mustChangePassword` is `true`, their sessions may only use `GET /me`, `POST /me/password` and
  `DELETE /sessions/current`; every other route answers 403.
- `name` is a string of 1 to 100 characters. `locale` is two or three lower-case letters, optionally followed by
  `-` and two upper-case letters (`en`, `pl-PL`, `fil`). A value that breaks these rules answers 400.

## Sessions

### `POST /sessions`

Body `{ "email", "password" }`. The e-mail address is matched case-insensitively.

- 201 `{ "token", "mustChangePassword" }`. The token is an opaque string; `lastLoginAt` becomes the current time.
- 400 when `email` or `password` is missing or not a string.
- 401 when there is no such user or the password is wrong.
- 403 when the password is right but the account is suspended.

### `DELETE /sessions/current` (any role)

204: the session ends, and its token answers 401 from then on.

## The caller's own account

### `GET /me` (any role)

200 with the user object.

### `PATCH /me` (any role)

Body with `name`, `locale` or both. 200 with the updated user object; 400 when neither is given or a value is invalid.

### `POST /me/password` (any role)

Body `{ "currentPassword", "newPassword" }`. `newPassword` is 12 to 128 characters and differs from the current one.

- 204: the password is changed, `mustChangePassword` becomes `false`, and every session of the user ends (the user
  signs in again with the new password).
- 400 when a field is missing or `newPassword` breaks the rules; 403 when `currentPassword` is wrong.

## Administration

### `GET /admin/users` (admin, support)

Query parameters, all optional:

- `q`: only users whose `email` or `name` contains `q`, ignoring case.
- `status`: `active` or `suspended`; only users with that status.
- `sort`: `email`, `name` or `createdAt`, ascending; with a leading `-` (`-createdAt`) descending. Default `createdAt`.
- `page`: a whole number from 1 (the default); 50 users per page.

200 `{ "users": [user objects], "total" }`, where `total` counts every matching user, not only this page. A `page`
past the end gives an empty `users`. 400 when `page` is not a whole number of at least 1.

### `PATCH /admin/users/:id`

Body with `name` (admin, support), `role` (admin only; `admin`, `support` or `member`), or both. 200 with the updated
user object. 400 when neither is given or a value is invalid; 403 when a support user sends `role`; 409 when an
admin changes their own role.

### `POST /admin/users/:id/suspend` and `POST /admin/users/:id/reinstate` (admin)

No body. 200 with the updated user object, whose `status` is `suspended` or `active`. A suspended user cannot sign
in until reinstated. 409 when an admin tries to suspend themself.

### `POST /admin/users/:id/reset-password` (admin, support)

No body. 200 `{ "temporaryPassword" }`: 12 characters from `A-Z`, `a-z` and `0-9`, which support passes on to the
user by phone. The old password stops working, the temporary one works, and `mustChangePassword` becomes `true`.

### `POST /admin/users/bulk-suspend` (admin)

Body `{ "ids": [...] }`: 1 to 50,000 strings; the same id may appear more than once. Every existing user in the list
is suspended, as if suspended one by one.

- 200 `{ "suspended", "notFound" }`: `suspended` is how many distinct users the list names (including ones that
  were suspended already); `notFound` lists the ids that name no user, each once, in the order they first appear.
- 400 when `ids` is not such a list; 409 when it contains the caller's own id, and then nothing changes.

## `GET /health`

200 `{ "ok": true }`.
