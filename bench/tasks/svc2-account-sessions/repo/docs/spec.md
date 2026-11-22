# accounts: specification

The account service of our new web app. People register with an email address and a password, sign in, and stay
signed in through a session cookie. Someone who forgot their password asks for a reset code by email and sets a new
password with it. A small admin console lets support staff find accounts and disable or re-enable them.

The service runs behind our HTTPS load balancer at `https://accounts.example.com`; the web app is served from the
same site and calls these routes from the browser.

## Running the service

`createServer(deps)` in `src/server.js` returns an `http.Server`; the caller decides when to listen. All state and
all outside effects go through `deps`:

| dependency | what it is |
| --- | --- |
| `store` | The data store, `createStore()` from `src/store.js` (see below). All account and session data lives there. |
| `mailer` | `mailer.send({ to, kind, code })` sends an email and returns a promise. The only kind is `'reset'`. |
| `clock` | `clock.now()` returns the current time in milliseconds since the epoch. Every time comes from it. |
| `logger` | `logger.info(message, fields)`, `logger.warn(...)`, `logger.error(...)`. Optional; silent by default. |
| `config` | `{ adminEmails }`: the email addresses (any letter case) of the accounts that may use the admin console. |

### `store`

Behaves like the database client used in production: every method is asynchronous and returns copies, so a record
read from the store is a snapshot, not a live object. Records live in named tables (any name; a table exists once a
record is inserted into it) and every record has a string `id`, unique within its table.

- `insert(table, record)` adds a record and resolves to `true`, or to `false` when the table already holds a record
  with that `id`.
- `get(table, id)` resolves to the record or `null`.
- `update(table, id, changes)` sets the given fields and resolves to the updated record, or `null` when there is none.
- `remove(table, id)` resolves to `true` when a record was removed, `false` when there was none.
- `find(table, query)` resolves to an array of the records whose fields equal every field of `query`
  (`find(table, {})` gives all of them), in the order they were inserted.

## Conventions

- Requests and responses are JSON (`content-type: application/json`). Errors are `{ "error": "<message>" }` with the
  status code given below.
- On a route that takes a body, a body that is missing, larger than 16 KiB, not valid JSON or not a JSON object is
  answered with 400.
- Routes marked *signed in* need a valid session cookie and answer 401 without one. Routes marked *admin* are signed in,
  and an account whose email is not in `config.adminEmails` gets 403.
- Unknown routes answer 404.

## Accounts

An account has an `id` (a string chosen by the service), an `email`, a `name`, a password and a `disabled` flag
(`false` when created).

- **Email.** At most 254 characters, no whitespace, exactly one `@` with at least one character before and after it.
  Addresses are compared without regard to letter case and are kept and returned in lower case. Two accounts never
  have the same address.
- **Name.** A string of 1 to 100 characters.
- **Password.** A string of 12 to 128 characters. Any characters are allowed.

## Sessions

Signing in starts a session. The service sets a cookie on the login response, and the browser sends it back with
every later request. A session lasts 30 days from sign-in, or until the user logs out.

## Routes

### `POST /accounts`

Body `{ "email", "name", "password" }`.

- 201 `{ "id", "email", "name" }`. Registering does not sign the user in.
- 400 when a field is missing, not a string or not valid as described above.
- 409 when an account with this email exists.

### `POST /login`

Body `{ "email", "password" }`.

- 200 `{ "id", "email", "name" }` and the session cookie.
- 400 when a field is missing or not a string.
- 401 when no account has this email, the password is wrong or the account is disabled.

### `POST /logout`

- 204 without a body; the user is signed out. Also 204 when there was no session.

### `GET /me` (signed in)

- 200 `{ "id", "email", "name" }` of the signed-in account.

### `POST /password` (signed in)

Body `{ "current", "new" }`.

- 204 without a body: from now on the account signs in with the new password only.
- 400 when a field is missing or the new password is not valid.
- 403 when `current` is not the account's password.

### `POST /password-reset`

Body `{ "email" }`. For a password that has been forgotten.

- 202. The service creates a reset code for the account and mails it with
  `mailer.send({ to: <account email>, kind: 'reset', code })`. The code is a string of 8 digits (`'04718265'`).
- 400 when `email` is missing or not a string.

A code is valid for 15 minutes and can be used once. Asking again replaces the previous code with a new one.

### `POST /password-reset/confirm`

Body `{ "email", "code", "password" }`.

- 204 without a body: the account's password is now `password`, and the code is used up.
- 400 when a field is missing, the new password is not valid, or the code is not the account's current code or
  has expired.

### `GET /admin/users?q=<text>` (admin)

- 200 `{ "users": [ { "id", "email", "name", "disabled" } ] }`: the accounts whose email or name contains `q`,
  without regard to letter case, sorted by email. Without `q`, or with an empty one, all accounts.

### `POST /admin/users/:id/disable` (admin)

- 204 without a body. The account can no longer sign in.
- 404 when there is no account with this id.

### `POST /admin/users/:id/enable` (admin)

- 204 without a body. The account can sign in again.
- 404 when there is no account with this id.

### `GET /health`

- 200 `{ "ok": true }`.
