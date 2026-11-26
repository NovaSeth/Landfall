# library-desk: specification

The online desk of the city library. Patrons sign in with their library card number and PIN, see where their card
was recently used, search the catalogue and place holds. Branch staff see the holds queue.

## Running the service

`createServer(deps)` in `src/server.js` returns an `http.Server`; the caller decides when to listen.

| dependency | what it is |
| --- | --- |
| `store` | `createStore()` from `src/store.js`: sessions, sign-in history, holds and the catalogue. Asynchronous, returns copies. |
| `patrons` | `createPatrons()` from `src/patrons.js`. `await patrons.verify(card, pin)` returns `{ card, name }` or `null`. |
| `staffKeys` | `createStaffKeys()` from `src/staff-keys.js`. `staffKeys.whoIs(key)` returns `{ id, branch }` or `null`. |
| `clock` | `clock.now()`: the current time in milliseconds since the epoch. Every time window uses it. |
| `logger` | `logger.info/warn/error(message, fields)`. Optional; silent by default. |
| `config` | `{ trustedProxies, staffNetworks }`, both lists of IP addresses or CIDR ranges (`10.0.4.0/24`, `2001:db8::/32`). |

## Where requests come from

In production the service runs behind the library's load balancer, and in some branches behind a branch proxy as
well. Every proxy in front of the service appends the address it received the request from to the
`X-Forwarded-For` request header (creating it when there is none), so the header is a comma-separated list of
addresses, the newest last. `config.trustedProxies` lists the addresses and ranges of these proxies. Requests can
also reach the service directly, without any proxy.

The **client address** of a request is the address of the patron's or staff member's device as it was seen by the
first proxy, or by the service itself when no proxy was involved. `src/net.js` has helpers for addresses and ranges.
IPv4 addresses are written in dotted decimal; an IPv4-mapped IPv6 address (`::ffff:192.0.2.1`) counts as the IPv4
address.

## Conventions

- Requests and responses are JSON. Errors are `{ "error": "<message>" }` with the status given below.
- A route that takes a body answers 400 when the body is missing, larger than 16 KiB or not valid JSON.
- *Signed in* routes need `Authorization: Bearer <session token>`; 401 when it is missing, unknown or expired.

## Sign-in

### `POST /sign-in`

Body `{ "card": "<14 digits>", "pin": "<4 to 8 digits>" }`.

- 400 when `card` or `pin` is not a string of that form.
- 429 when the client address has had 10 failed sign-ins in the last 15 minutes. The PIN is not checked.
- 423 when the card has had 5 failed sign-ins in the last 15 minutes, from any address. The PIN is not checked.
- 401 when the card and PIN do not match. This counts as a failed sign-in for the client address and for the card.
- 200 `{ "token": "<session token>", "expiresAt": "<ISO time>" }` when they match. A session lasts 8 hours. The
  sign-in is added to the card's history with the time and the client address.

Requests answered 429 or 423 are not failed sign-ins themselves. "In the last 15 minutes" means at most 15 minutes
(900 000 ms) before now; an attempt exactly 15 minutes old no longer counts.

### `GET /me` (signed in)

200 `{ "card", "name" }`.

### `GET /me/sign-ins` (signed in)

200 `{ "signIns": [ { "at": "<ISO time>", "address": "<client address>" }, ... ] }`: the card's last 20
successful sign-ins, newest first. Patrons use it to spot sign-ins that were not theirs.

## Catalogue and holds

### `GET /catalogue?q=<text>` (public)

200 `{ "items": [ { "id", "title", "author", "available" } ] }`: the items whose title or author contains `q`
(case-insensitive). 400 when `q` is missing or longer than 200 characters. At most 60 searches per client address
in any 60 seconds: the 61st and later are answered 429 until older ones have left the window. A search counts
while it is less than 60 seconds (60 000 ms) old; a search exactly 60 seconds old no longer counts.

### `POST /holds` (signed in)

Body `{ "itemId": "<id>" }`. 201 `{ "id", "itemId", "card", "placedAt" }`; 404 for an unknown item; 409 when the card
already holds this item.

### `GET /holds` (signed in)

200 `{ "holds": [ ... ] }`: the card's own holds, oldest first.

## Staff

### `GET /staff/holds`

The holds queue of all patrons, oldest first: 200 `{ "holds": [ ... ] }`. Needs `Authorization: Staff <key>` with a
key known to `staffKeys` (401 otherwise), and staff keys only work from inside the branches: when the client address
is not in `config.staffNetworks` the answer is 403.

### `GET /health`

200 `{ "ok": true }`.
