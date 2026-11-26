# accounts: sign-in and password reset

The customer web site (`https://konto.example.pl`) signs people in with their email address and password, shows
who is signed in, and lets people who forgot their password set a new one through a link sent by email. The site's
front end relies on this API exactly as it behaves today, including the parts that look odd. This document is the
contract; it describes the module as it runs in `legacy/` and as it must keep behaving on the new app kit and
document store.

## Running the service

`createServer(deps)` in `src/server.js` returns an `http.Server`; the caller decides when to listen.

| dependency | what it is |
| --- | --- |
| `db` | `createDb()` from `src/db.js`, the document store (see the comments in that file). All data lives there. |
| `mailer` | `mailer.send({ to, template, data })` queues an email and resolves when it is queued; it may reject. |
| `clock` | `clock.now()`: the current time in milliseconds since the epoch. Every time comes from it. |
| `logger` | `logger.info/warn/error(message, fields)`. Optional. |
| `config` | `{ siteUrl }`: the public origin of the web site, `https://konto.example.pl` in production (no trailing slash). |

The module registers its routes in `registerAccounts(app, deps)` (`src/accounts.js`).

## Users

The users were migrated from the old user file into `db.collection('users')`. Every user document is:

```json
{ "_id": "u-1001", "email": "Anna.Nowak@Example.com", "email_key": "anna.nowak@example.com", "name": "Anna Nowak", "password_hash": "sha256$9f2c4a1b7e3d5c60$<hex>" }
```

- `email` is the address as the user typed it when they registered; mails go to it as it is.
- `email_key` is `email` with surrounding whitespace removed and lower-cased. An address that comes in (sign-in,
  reset) is looked up the same way: trimmed, lower-cased, compared with `email_key`. So `" ANNA.nowak@example.com"`
  is Anna.
- `password_hash` of a migrated user is in the old format `sha256$<salt>$<hex>`, where `<hex>` is the hex SHA-256 of
  the salt followed by the password (UTF-8). Those users must still be able to sign in with their password. How a
  password set through this module is stored is up to the module, as long as sign-in works with it.

The module may add fields to user documents and may use other collections.

## Errors

Errors are `{ "error": "<code>" }` with these codes:

| status | code | when |
| --- | --- | --- |
| 400 | `bad_request` | a route that takes a body got none, an invalid one, or JSON that is not an object |
| 400 | `invalid_token` | the reset token is not one the service handed out, or can no longer be used |
| 401 | `bad_credentials` | sign-in with an unknown address or a wrong password (the same answer for both) |
| 401 | `unauthenticated` | `GET /me` without a valid session token |
| 410 | `expired_token` | the reset token is older than 30 minutes |
| 422 | `weak_password` | the new password is not a string of 10 to 128 characters |
| 500 | `internal` | anything else went wrong |

## Routes

### `POST /login`

Body `{ "email", "password" }`. 200 `{ "token": "<session token>", "user": { "id", "email", "name" } }` where `id` is
the user's `_id`. The password is checked exactly as typed (no trimming, no case change). 401 `bad_credentials`
otherwise.

### `GET /me`

`Authorization: Bearer <session token>`. 200 `{ "id", "email", "name" }`, or 401 `unauthenticated`.

### `POST /password-reset`

Body `{ "email" }`. **Always** answers 202 `{ "status": "queued" }`, whether or not the address belongs to a user,
and also when the mailer fails: the site shows "if this address has an account, we sent a link" either way.

For an address that belongs to a user, the service creates a reset token valid for 30 minutes from the clock and
sends one mail:

```js
mailer.send({
  to: user.email,                       // as stored, not the address typed in the form
  template: 'reset',
  data: { name: user.name, link, expires_minutes: 30 },
})
```

`link` is the address of the site's reset page, path `/reset`, with the token in the query parameter `token`
(`.../reset?token=<token>`). The token is made of URL-safe characters (`A-Z a-z 0-9 - _ .`), so it goes into the
link as it is. The reset page reads it from its address and sends it to `POST /password-reset/confirm`.

### `POST /password-reset/confirm`

Body `{ "token", "password" }`. Checked in this order: the token (400 `invalid_token` when it is not one the
service handed out; 410 `expired_token` once 30 minutes have passed since it was created, that is when the clock is
at or past creation + 30 minutes), then the password (422 `weak_password` unless it is a string of 10 to 128
characters; any characters are allowed). A request that fails on the password leaves the token usable.

On success: 204 without a body, and the user's password is the new one from now on.

### `GET /health`

200 `{ "ok": true }` (already in place).
