# mobile-auth: specification

Sign-in for our mobile app, and the small projects API the app talks to. The app signs a user in with email and
password and gets two tokens: a short-lived access token that it sends with every API call, and a long-lived
refresh token that it keeps on the device and exchanges for a new pair whenever the access token has run out. That
way people stay signed in for a month without typing their password again. Signing out ends this.

## Running the service

`createServer(deps)` in `src/server.js` returns an `http.Server`; the caller decides when to listen. All state and
all outside effects go through `deps`:

| dependency | what it is |
| --- | --- |
| `store` | `createStore()` from `src/store.js` (see below). All data the service keeps lives there. |
| `users` | `createUsers(list)` from `src/users.js`: the user directory, owned by the accounts team (see below). |
| `clock` | `clock.now()` returns the current time in milliseconds since the epoch. Every timestamp comes from it. |
| `newId` | `newId()` returns a fresh unique id (a string). Optional; `crypto.randomUUID` by default. |
| `logger` | `logger.info(message, fields)`, `logger.warn(...)`, `logger.error(...)`. Optional; silent by default. |
| `config` | `{ signingKey, accessTtlSec, refreshTtlSec }`: the secret that tokens are signed with (a string of at least 32 characters) and the lifetimes of access and refresh tokens in seconds (600 and 2592000 in production). |

### `store`

Behaves like the database client used in production: every method is asynchronous and returns copies. Records live
in named collections (any name the service chooses); each record has a string `id`, unique within its collection.

- `insert(collection, record)` adds a record and resolves to `true`, or to `false` when the id is taken.
- `get(collection, id)` resolves to the record or `null`.
- `find(collection, where)` resolves to the records whose fields equal those in `where` (`{}` gives all of them).
- `update(collection, id, changes, where)` sets the fields in `changes` and resolves to the updated record, or to
  `null` when there is no such record. `where` is optional: when given, the update happens only if every field
  named in it has that value at that moment, as in SQL `UPDATE ... WHERE id = ? AND field = ?`; otherwise
  nothing changes and it resolves to `null`.
- `remove(collection, id)` resolves to `true` when a record was removed, `false` when there was none.

### `users`

A user is `{ id, email, scopes, disabled }`: `scopes` is the array of scopes the account may be given.

- `verify(email, password)` resolves to the user when the password is right (the email is compared without regard
  to case), otherwise to `null`. A disabled account is returned too, with `disabled: true`.
- `get(id)` resolves to the user or `null`.
- `disable(id)` marks the account disabled and resolves to `true`, or to `false` when there is no such user.

## Scopes

There are three: `projects:read`, `projects:write` and `admin`. Wherever a request or a response carries a `scope`,
it is a space-delimited list of scope names as in OAuth 2.0 (RFC 6749, section 3.3); their order does not matter.
A requested `scope` that is empty, is not a string, or names an unknown scope is answered with 400
`{ "error": "invalid_scope" }`.

## Tokens

Both tokens are JSON Web Tokens (RFC 7519) in compact form, signed with HMAC SHA-256 (`HS256`, RFC 7518) using
`config.signingKey` (the HMAC key is the string's UTF-8 bytes). Their claims are `sub` (the user id), `iat` (when the token was issued, in whole seconds since
the epoch, from the clock), `exp` (`iat` plus the lifetime: `accessTtlSec` for an access token, `refreshTtlSec` for
a refresh token), `jti` (a fresh id) and `scope` (the granted scopes). A token is valid until its `exp`.

Login and refresh answer with a **token response**: 200
`{ "access_token", "refresh_token", "token_type": "Bearer", "expires_in": <accessTtlSec>, "scope" }`.

API calls carry the access token as `Authorization: Bearer <access token>` (RFC 6750). When the header is missing,
or the token is not valid (bad signature, expired, malformed), the answer is 401 `{ "error": "invalid_token" }`
with a `WWW-Authenticate: Bearer` header. When the token is valid but lacks the scope a route needs, the answer is
403 `{ "error": "insufficient_scope" }` with `WWW-Authenticate: Bearer error="insufficient_scope"`.

## Conventions

- Requests and responses are JSON (`content-type: application/json`), and every response has
  `cache-control: no-store`. Errors are `{ "error": "<code>" }` with the status codes given below.
- A request body is at most 8 KiB. A larger body is answered with 413; a body that is missing, is not valid JSON
  or is not a JSON object is answered with 400.
- Fields that a route does not know are ignored.

## Routes

### `POST /auth/login`

Body `{ "email", "password", "scope" }`; `scope` is optional.

- 200 token response. The granted scope is the requested one, or every scope of the account when none is asked for.
- 400 `invalid_request` when `email` or `password` is missing or not a string; 400 `invalid_scope` when the
  requested scope is not one the account has (see Scopes).
- 401 `{ "error": "invalid_credentials" }` when the email or the password is wrong, or the account is disabled.

### `POST /auth/refresh`

Body `{ "refresh_token", "scope" }`; `scope` is optional. The app calls this when its access token has expired.

- 200 token response with a new access token and a new refresh token. The presented refresh token has been used up
  and does not work again. Without `scope` the new pair has the scope of the presented token; an app that needs
  less may ask for a narrower `scope`.
- 400 `invalid_request` when `refresh_token` is missing or not a string; 400 `invalid_scope` (see Scopes).
- 401 `{ "error": "invalid_grant" }` when the refresh token is not valid: bad signature, expired, malformed,
  already used, or signed out.

### `POST /auth/logout`

Body `{ "refresh_token" }`. The app calls this when the user signs out.

- 204 without a body, also when the token is unknown, expired or already signed out. The refresh token does not
  work any more.
- 400 `invalid_request` when `refresh_token` is missing or not a string.

### `GET /me` (any valid access token)

- 200 `{ "id", "email", "scopes" }` of the signed-in user, from the directory.

### Projects

A project is `{ "id", "name", "description", "createdAt", "updatedAt" }`. `name` is a string of 1 to 100
characters, `description` a string of at most 1000 characters (`""` when not given), and the times are ISO 8601
from the clock. Every project belongs to the user who created it; for anyone else it does not exist (404).
Reading needs the scope `projects:read`, changing needs `projects:write`.

- `GET /projects` (read): 200 `{ "projects": [...] }`, the caller's own projects, oldest first.
- `POST /projects` (write): body `{ "name", "description" }`. 201 with the project; 400 `invalid_request` when a
  field is missing or invalid.
- `GET /projects/:id` (read): 200 with the project; 404 `not_found`.
- `PATCH /projects/:id` (write): body with `name` and/or `description`. 200 with the updated project (`updatedAt`
  set to now); 400 `invalid_request` when a given field is invalid; 404 `not_found`.
- `DELETE /projects/:id` (write): 204 without a body; 404 `not_found`.

### `POST /admin/users/:id/disable` (scope `admin`)

No body. Support uses this to lock an account. 204 without a body, and the user can no longer sign in; 404
`not_found` when there is no such user.

### `GET /health` (public)

- 200 `{ "ok": true }`.

Any other route answers 404 `{ "error": "not_found" }`.
