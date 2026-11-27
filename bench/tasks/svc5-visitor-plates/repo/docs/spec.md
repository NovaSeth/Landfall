# visitor-plates: specification

Visitor parking for a residential zone. Residents register a visitor's car for a day; enforcement officers check
plates with a handheld (the camera reads the plate and sends it); the zone admin keeps a list of banned plates.

## Running the service

`createServer(deps)` in `src/server.js` returns an `http.Server`; the caller decides when to listen.

| dependency | what it is |
| --- | --- |
| `store` | `createStore()` from `src/store.js`: the database client. Collections `permits` and `bans`. Every method is asynchronous and returns copies. |
| `accounts` | `createAccounts()` from `src/accounts.js`. `accounts.userFor(token)` gives the account `{ id, role, name, flat, phone }` of a sign-in token, or `null`. `role` is `resident`, `officer` or `admin`; `flat` is the resident's flat number (empty for others). |
| `clock` | `clock.now()`: the current time in milliseconds since the epoch. |
| `logger` | `logger.info/warn/error(message, fields)`. Optional. |

## Conventions

- Every route except `GET /health` needs `Authorization: Bearer <token>`: 401 without a valid token, 403 when the
  account does not have the route's role.
- Requests and responses are JSON; errors are `{ "error": "<message>" }`. A body that is missing, larger than 16 KiB
  or not a JSON object answers 400.
- Days are calendar days in UTC, written `YYYY-MM-DD`. *Today* is the UTC date of `clock.now()`. A week runs from
  Monday to Sunday.

## Plates

People type plates in many ways: `wa 123-45`, `WA12345`, `Wa-12345`. A plate as typed is at most 20 characters of
letters `A`-`Z` in either case, digits, spaces and hyphens. Its *canonical form* is that text with the spaces and
hyphens removed and the letters upper-cased: all three examples are `WA12345`. A canonical plate is 2 to 8
characters. Plates are the same plate when their canonical forms are equal. The service keeps, compares and returns
plates in canonical form only, everywhere (permits, checks, bans). Input that is not a plate answers 400.

## Residents

- `POST /permits` with `{ "plate", "date" }` registers a permit for that plate on that day. `date` must be a real
  date from today to 14 days ahead. 201 `{ "id", "plate", "date", "createdAt" }`.
  - 403 when the plate is banned. Nothing is recorded.
  - 409 when the plate already has a permit for that day (from any resident), or when it already has 3 permits in
    that week (from any residents together).
- `GET /permits` answers 200 `{ "permits": [...] }`: the signed-in resident's own permits (same fields), by date and
  then by registration.
- `DELETE /permits?plate=<plate>&date=<date>` cancels the permit for that plate on that day, for example when the
  visit is called off. 204; 404 when there is no such permit; 400 when the plate or date is invalid.

## Officers

`GET /check?plate=<plate>` answers 200 `{ "plate", "permitted", "banned" }`. `permitted` is true when the plate has a
permit for today and is not banned; `banned` says whether it is on the ban list. When the plate has a permit for
today, the answer also holds `"flat"`: the flat number of the resident who registered it, so the officer can call
at the right door. 400 when the plate is invalid.

## Admin

- `POST /bans` with `{ "plate", "reason" }` (`reason`: 1 to 200 characters, for the admins' own records) bans a plate.
  201 `{ "plate", "reason", "createdAt" }`; 409 when it is already banned. Permits that exist stay, but the officer's
  check reports the plate as banned and not permitted.
- `GET /bans` answers 200 `{ "bans": [...] }` in the order they were added.
- `DELETE /bans/<plate>` lifts a ban: 204; 404 when the plate is not banned.

## Health

`GET /health` answers 200 `{ "ok": true }` without a token.
