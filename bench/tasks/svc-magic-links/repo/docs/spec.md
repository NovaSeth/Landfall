# Sign-in service: specification

Passwordless sign-in for the customer portal. A user types their e-mail address, receives a sign-in link, opens it and is
signed in. Users can also move their account to a new e-mail address. The portal's web UI is the only client; it talks
to this service over JSON and forwards `/auth/*` and `/account/*` from the public site `config.appUrl` to it.

Accounts are created by the back office and kept in the store (`src/store.js`). This service never creates or deletes
accounts. Each account has an `id`, an e-mail address (`email`) and a display `name`, and an address belongs to at most
one account.

## Interface

`createServer({ store, mailer, clock, logger, config })` in `src/server.js` returns an `http.Server`; the caller decides
when to listen. Everything the service depends on is passed in, and all state lives in the `createServer` instance:

- `store` - the account store from `createStore()` (`src/store.js`): `addAccount`, `getAccount`, `findAccountByEmail`,
  `updateAccount`. Accounts are read and changed only through it. Sign-in links, pending address changes and sessions
  may be kept in memory inside the instance.
- `mailer.send({ to, subject, text })` - sends one plain-text e-mail. `to` is a single bare address. It returns a promise
  that resolves when our mail provider has accepted the message, which can take several seconds, and rejects when the
  provider refuses it.
- `clock.now()` - the current time in milliseconds since the epoch. Every handler takes time from it, never from
  `Date.now()` or `new Date()`, so tests can freeze and advance time.
- `logger` - `{ info(message), warn(message), error(message) }`, each taking one string. Operations read these lines.
- `config.appUrl` - the public origin of the portal, for example `https://app.example.pl` (no trailing slash).

## Conventions

- Request bodies are JSON objects of at most 4 KB (4096 bytes); a larger body answers 413.
- Responses are JSON. Errors are `{ "error": "<message>" }` with the status code given below.
- An e-mail address is at most 254 characters.
- Authenticated routes take `Authorization: Bearer <session token>`. A missing, unknown or ended session answers 401.
- Unknown routes answer 404.

## Routes

### `GET /health`

200 `{ "ok": true }`. (Exists already.)

### `POST /auth/request`

Body: `{ "email": "<address>", "next": "<path>" }`; `next` is optional.

Sends a sign-in link. When the address belongs to an account, an e-mail goes to the account's address with the subject
`Your sign-in link` and a text that contains the link

    <config.appUrl>/auth/confirm?token=<sign-in token>

Addresses without an account receive nothing.

`next` is the page on this site the user was trying to open, for example `/invoices/7?tab=pdf`. It is remembered with the
link and returned as `redirectTo` when the link is opened. Without `next`, `redirectTo` is `/`.

- 202 `{ "ok": true }` - the request was accepted.
- 400 - `email` is missing or is not an e-mail address.

### `GET /auth/confirm?token=<sign-in token>`

Opens a sign-in link: starts a new session for the link's account.

- 200 `{ "token": "<session token>", "redirectTo": "<path>" }` - the UI stores the session token and navigates to
  `redirectTo`.
- 400 - the token is missing or is not a valid sign-in link.

### `GET /account` (session required)

200 `{ "id": <id>, "email": "<address>", "name": "<name>" }` for the account of the session.

### `POST /account/email` (session required)

Body: `{ "email": "<new address>" }`.

Starts moving the account to a new address. The new address receives an e-mail with the subject
`Confirm your new e-mail address` and a text that contains the link

    <config.appUrl>/account/email/confirm?token=<confirmation token>

The account keeps its current address until the link is opened. A newer request replaces an earlier pending one; only the
latest link can complete the change.

- 202 `{ "ok": true }` - the confirmation e-mail is on its way.
- 400 - `email` is missing or is not an e-mail address.
- 409 - the address already belongs to an account (this one included).

### `GET /account/email/confirm?token=<confirmation token>`

Opens a confirmation link and completes the change: the account's address becomes the new one. No session is needed, since
the user often opens the link on another device.

- 200 `{ "email": "<new address>" }`.
- 400 - the token is missing or is not a valid confirmation link.
- 409 - the address has meanwhile been taken by another account.

Sessions belong to the account, not to its address: after the change every session of the account keeps working and
`GET /account` shows the new address. From then on sign-in links go to the new address; the old address no longer belongs
to any account.

### `POST /auth/logout` (session required)

Ends the session used for the call. Other sessions of the same account stay.

- 204, no body.

## Logging

- `info` when an e-mail is sent: to whom and which kind (sign-in or address confirmation).
- `warn` when a link is refused.
- `error` when the mailer fails or a request fails unexpectedly.
