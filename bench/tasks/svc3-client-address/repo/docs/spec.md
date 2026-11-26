# member-accounts: specification

The account service of the members' portal: people sign up with their e-mail address and a password, sign in, see
where they are signed in, sign out, and reset a forgotten password. Sign-up, sign-in and reset requests are
throttled, and every account event goes to the audit log that support uses to answer "was that me?" questions.

## Running the service

`createServer(deps)` in `src/server.js` returns an `http.Server`; the caller decides when to listen. All state and
all outside effects go through `deps`:

| dependency | what it is |
| --- | --- |
| `store` | `createStore()` from `src/store.js`: users, sessions, reset tokens and throttle counters. Asynchronous, returns copies. |
| `clock` | `clock.now()` returns the current time in milliseconds since the epoch. Every timestamp and every throttle window comes from it. |
| `mailer` | `mailer.send({ to, subject, text })` sends an e-mail. May return a promise. |
| `audit` | `audit.record(entry)` appends one entry to the audit log (see below). |
| `logger` | `logger.info(message, fields)`, `logger.warn(...)`, `logger.error(...)`. Optional; silent by default. |
| `config` | `{ trustedProxies, resetUrl }`, see below. |

`config.trustedProxies` is an array of the IP addresses (as text) of our load balancers; it may be empty or missing.
`config.resetUrl` is the address of the reset page in the portal, for example `https://portal.example.com/reset`.

## Deployment

In production the service runs behind our load balancers. A request may pass through more than one of them (the
edge balancer, then the internal one), so the service sees the connection of the last balancer. Each balancer
appends the address it received the connection from to the `X-Forwarded-For` request header, creating the header
when there is none: the usual comma-separated list of addresses, client first (`X-Forwarded-For: 203.0.113.7,
10.0.0.2`). The balancers do not set, change or remove any other header.

Developers and some internal tools connect to the service directly, without a balancer.

**The client address** of a request is the IP address of the computer the person using the portal sits at: for a
direct connection the address of the connection, behind the balancers the address the first balancer received the
connection from. Throttles, sessions and the audit log all go by the client address. IPv4 addresses are written in
dotted decimal (`203.0.113.7`); IPv4 addresses that arrive in the IPv4-mapped IPv6 form (`::ffff:203.0.113.7`) are
written as plain IPv4. IPv6 addresses are written in their usual compressed lower-case form (RFC 5952,
`2001:db8::17`).

## Conventions

- Requests and responses are JSON (`content-type: application/json`). Errors are `{ "error": "<message>" }`.
- On a route that takes a body, a body that is missing, larger than 16 KiB or not valid JSON is answered with 400.
- Signed-in routes take `Authorization: Bearer <token>` and answer 401 when it is missing or not a live session.
- E-mail addresses are compared after trimming and lower-casing; that form is the one stored and returned.
- A throttled request is answered with 429 and does nothing else (no password check, no mail, no new account).

## Throttles

Every throttle counts in a fixed window: the first counted event starts a window of the given length, and when it
has passed the count starts again from zero.

| throttle | key | counts | limit |
| --- | --- | --- | --- |
| sign-in by address | client address | failed sign-ins | after 5 failures in 15 minutes, every sign-in from that address is 429 until the window ends |
| sign-in by account | e-mail address | failed sign-ins | after 10 failures in 15 minutes, every sign-in to that account is 429 until the window ends |
| reset requests | client address | reset requests | 3 per hour; the 4th and later are 429 |
| sign-ups | client address | sign-up requests | 5 per hour; the 6th and later are 429 |

Requests answered 400 are not counted by any throttle. For the reset and sign-up throttles, a request answered 429
still counts (so the 4th and every later reset request in the window are 429). A sign-in answered 429 is not
counted as a failure. A sign-in that is answered 429 is not checked, so a correct password
does not get through either.

## Routes

### `POST /signup`

Body `{ "email", "password" }`. `email` is a string of at most 254 characters with exactly one `@` and something
on both sides of it, and no whitespace inside. `password` is a string of 8 to 128 characters.

- 201 `{ "id", "email" }`.
- 400 when the body or a field is not valid; 409 when an account with this e-mail exists; 429 when throttled.

### `POST /login`

Body `{ "email", "password" }`, both strings.

- 200 `{ "token" }`: a new session. The token is what later requests send as the bearer token.
- 401 `{ "error": "invalid email or password" }` for an unknown e-mail or a wrong password (the same answer for both).
- 400 when the body is not valid; 429 when throttled.

### `GET /sessions` (signed in)

- 200 `{ "sessions": [ { "id", "createdAt", "address", "current" } ] }`: the live sessions of the signed-in user,
  oldest first. `address` is the client address of the sign-in that created the session, `createdAt` is ISO 8601,
  `current` is true for the session the request came with.

### `POST /logout` (signed in)

- 204: the session the request came with ends.

### `POST /password-reset`

Body `{ "email" }`.

- 202 `{ "ok": true }` whether or not an account has this e-mail. When one has, the service mails it a link,
  `<resetUrl>?token=<token>`, valid for 30 minutes and for one use.
- 400 when the body is not valid; 429 when throttled.

### `POST /password-reset/confirm`

Body `{ "token", "password" }`; `password` as at sign-up.

- 204: the password is changed, the token is used up, and every session of the account ends.
- 400 when the token is unknown, used or expired, or the password is not valid.

### `GET /health`

- 200 `{ "ok": true }`.

## The audit log

`audit.record(entry)` gets one entry per event: `{ at, event, address, userId, email }`, where `at` is ISO 8601 from
the clock, `address` the client address, and `userId` and `email` are present when known.

| event | when |
| --- | --- |
| `signup` | an account was created |
| `login.success` | a sign-in succeeded |
| `login.failure` | a sign-in was refused with 401 |
| `login.throttled` | a sign-in was refused with 429 |
| `logout` | a session was ended by `POST /logout` |
| `password_reset.requested` | a reset was requested (answered 202) |
| `password_reset.completed` | a password was changed with a reset token |
