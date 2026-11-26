# TV pairing: specification

Our TV and kiosk apps sign in through the OAuth 2.0 Device Authorization Grant (RFC 8628). The TV asks for a pair
of codes and shows the short user code. The person opens the pairing page on their phone, signs in, types the code
and approves. Meanwhile the TV polls until it receives an access token.

The TV apps (three generations of them, some no longer updated) and the pairing page were built against the old
module (`src/legacy/pairing.js`). They rely on everything below, including the parts where it departs from the RFC
or looks odd. This document describes that behaviour. None of it may change in the port.

## Running the service

`createServer(deps)` in `src/server.js` returns an `http.Server` and mounts the routes with
`registerPairing(router, deps)` from `src/pairing.js`.

| dependency | what it is |
| --- | --- |
| `store` | `createStore()` from `src/store.js`. All pairing state lives in it (collections of your choice). |
| `users` | `createUsers()` from `src/users.js`. On the pairing-page routes the router turns `Authorization: Bearer <session token>` into `ctx.user` (`{ id, name, admin }`). |
| `clock` | `clock.now()`: the current time in milliseconds since the epoch. |
| `logger` | `{ info, warn, error }`, optional. Operations reads these logs. |
| `config` | `{ verificationUri, clients }`: the pairing page URL (`https://tv.example.com/pair`) and the registered apps, `[{ client_id: 'tv-app', name: 'Living-room TV' }, ...]`. |

The service runs as a single process. "Now" is `clock.now()`.

## Two error formats

- **Device routes** (`/device/code`, `/device/token`, `/tv/me`) answer errors the OAuth way:
  `{ "error": "<code>" }`, optionally with `error_description`. The TV apps read only `error`.
- **Pairing-page routes** (`/device/verify`, `/device/approve`) answer errors in the project's format:
  `{ "error": { "code": "<CODE>", "message": "<text>" } }`.

**All request bodies are JSON** (`content-type: application/json`), including on the device routes, where RFC 8628
uses form encoding. The old TV apps send JSON.

## Codes

- The **user code** is 8 characters from `BCDFGHJKLMNPQRSTVWXZ` (20 consonants, no vowels, so no words). It is shown
  and returned as two groups of four with a hyphen: `WDJB-MJHT`. Wherever a user code is typed in, it is accepted in
  any case and with or without the hyphen and spaces (`wdjb mjht`, `WDJBMJHT` and `wdjb-mjht` are the same code).
- The **device code** is an opaque string that only the TV sees.
- A pairing **expires 600 seconds after it was issued**: from that moment on it counts as expired.
- An **access token** is an opaque string. It is valid for 3600 seconds after it was issued.

## Device routes

### `POST /device/code`

Body `{ "client_id": "tv-app" }`.

- 200 `{ "device_code", "user_code", "verification_uri", "verification_uri_complete", "expires_in": 600, "interval": 5 }`.
  `verification_uri` is `config.verificationUri`. `verification_uri_complete` is
  `<verificationUri>?user_code=<the user code without the hyphen>`, for example
  `https://tv.example.com/pair?user_code=WDJBMJHT`. The QR codes printed by older TVs depend on that form.
- 400 `invalid_request` when `client_id` is missing or not a string. 400 `invalid_client` when it is not a
  registered app.

### `POST /device/token`

Body `{ "grant_type": "urn:ietf:params:oauth:grant-type:device_code", "device_code": "...", "client_id": "tv-app" }`.
The checks run in this order:

1. 400 `unsupported_grant_type` when `grant_type` is not exactly the value above.
2. 400 `invalid_request` when `client_id` is missing; 400 `invalid_client` when it is not a registered app.
3. 400 `invalid_request` when `device_code` is missing; 400 `invalid_grant` when there is no such device code, or its
   token has already been issued.
4. 400 `expired_token` when the pairing has expired.
5. **Polling speed.** Every pairing has an interval, 5 seconds at first, and remembers when it was last polled (at
   first, when it was issued). A poll that comes less than the interval after the last poll answers 400 `slow_down`,
   and the interval of that pairing grows by 5 seconds. Every poll, early or not, counts as the last poll. Example:
   issued at 0 s, polls at 5 s (fine), 7 s (`slow_down`, the interval is now 10 s), 15 s (`slow_down`, 15 s), 30 s
   (fine).
6. 400 `authorization_pending` while nobody has decided. 400 `access_denied` when the user denied.
7. When the user approved: 200 `{ "access_token", "token_type": "Bearer", "expires_in": 3600 }`. The token belongs to
   the user who approved and to the app. From then on the device code answers `invalid_grant`.

### `GET /tv/me`

With `Authorization: Bearer <access token>`: 200 `{ "userId", "clientId", "expiresAt" }` (`expiresAt` in ISO 8601,
for example `2026-03-02T09:00:00.000Z`). 401 `invalid_token` when the header is missing, the token is unknown, or
it has expired.

## Pairing-page routes (signed in)

Both answer 401 `UNAUTHENTICATED` without a valid session token.

### `GET /device/verify?user_code=...`

What the page shows before the person approves, so that they can check which app they are pairing:
200 `{ "user_code": "WDJB-MJHT", "client_id": "tv-app", "client_name": "Living-room TV" }`.

- 404 `UNKNOWN_CODE` when no pending pairing has this code (never issued, expired, or already decided).

### `POST /device/approve`

Body `{ "user_code": "wdjb-mjht", "approve": true }`. `approve: false` denies.

- 200 `{ "status": "approved" }` or `{ "status": "denied" }`. The pairing is now bound to the signed-in user.
- 400 `BAD_INPUT` when `approve` is not `true` or `false`.
- 404 `UNKNOWN_CODE` when no pairing with this code exists or it has expired.
- **409 `ALREADY_DECIDED`** when the pairing was already approved or denied.

### `GET /health`

200 `{ "ok": true }`. Already in `src/server.js`.
