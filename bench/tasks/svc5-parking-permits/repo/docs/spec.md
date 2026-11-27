# Parking permits: specification

Residents' parking permits for the city's three paid zones. Three clients use this module:

- the **call centre** app (token with role `clerk`): issues permits on the phone and cancels them;
- the **enforcement handhelds** (token with role `officer`): check a plate in a zone and list a zone's permits;
- the **street kiosks** (no token): a resident renews a permit with the permit number and the PIN from the letter
  they received.

All three were written against the legacy module (`src/legacy/permits.js`) and are not changing. Everything below,
odd parts included, is what they rely on. Where the legacy code and this document disagree, this document is the
contract.

## Running

`createServer(deps)` in `src/server.js` returns an `http.Server`. `deps`:

| dependency | what it is |
| --- | --- |
| `store` | The document store, `createStore()` from `src/store.js` (docs/store.md). All data lives there. |
| `auth` | `createAuth()` from `src/auth.js`. `auth.identify(token)` gives `{ id, role }` with `role` `'clerk'` or `'officer'`, or `null`. The app puts it in `ctx.user` (docs/app.md). |
| `clock` | `clock.now()` is the current time in milliseconds since the epoch. |
| `logger` | `logger.info/warn/error(message, fields)`. Optional. |

There is one instance of the service; nothing else writes to the collections the module uses. The module owns its
collections and their document shape: the permits of the legacy system will be migrated by a script written after
the port, against whatever shape the port uses.

## Basics

**Dates** are calendar days in UTC, written `YYYY-MM-DD`; "today" is the UTC date of `clock.now()`. A permit is
**valid** on the days from `validFrom` to `valid_until`, both included, unless it was cancelled.

**Zones** are `A`, `B` and `C`. Monthly rates: A 4000, B 2500, C 1250 cents.

**Plates** are normalized before anything else: letters upper-cased, spaces and hyphens removed (`"wx 1234-a"`
becomes `"WX1234A"`). A normalized plate is 2 to 8 characters `A-Z` and `0-9`. Plates are stored, compared and
answered in normalized form.

**Permit numbers** are `P` followed by six digits, numbered `P000001`, `P000002`, ... in the order permits are
issued. They are printed on the letter and on the windscreen sticker.

**PIN.** Every permit gets a PIN of six digits (a string; it may start with `0`). The call centre reads it to the
resident once, when the permit is issued; the letter repeats it. No route shows it again.

**Validity periods.** A period of `months` months that starts on day `S` ends on `addMonths(S, months)` minus one
day. `addMonths` keeps the day of the month and clips it to the last day of a shorter month. Examples: start
2026-03-02 + 1 month → valid until 2026-04-01; start 2026-01-31 + 1 month → addMonths gives 2026-02-28 → valid
until 2026-02-27 (yes, the clipping costs a day; residents have been told); start 2026-11-15 + 3 months → valid
until 2027-02-14.

**Fee** for `months` months in a zone: `rate × months`, with 5 % off when `months` is 3 or more, **rounded half to
even** to whole cents (the legacy database's rounding, and the accounting system reconciles against it).
Examples: C, 3 months: 3750 × 0.95 = 3562.5 → 3562; C, 5 months: 5937.5 → 5938; B, 3 months: 7125; A, 12 months:
45600; C, 1 month: 1250. `months` is an integer from 1 to 12.

## Conventions

- Errors are `{ "error": "<CODE>" }` with the status and code given below.
- Routes for the call centre and the handhelds answer 401 `{ "error": "UNAUTHENTICATED" }` without a valid token,
  before anything else. The kiosk route takes no token.
- A body that is missing or not valid JSON counts as a body of the wrong shape.

## The permit object

| field | meaning |
| --- | --- |
| `permitNo` | `"P000001"` |
| `reg_no` | the normalized plate. The field is called `reg_no` in every answer (the handhelds' name for it). |
| `zone` | `"A"`, `"B"` or `"C"` |
| `validFrom` | first valid day |
| `valid_until` | last valid day (snake_case, like `reg_no`) |
| `feeCents` | the fee charged when the permit was issued |
| `status` | `"active"` or `"cancelled"` |

## Call centre

### `POST /permits`: issue a permit

Body `{ "plate": "...", "zone": "B", "months": 3 }`. In this order:

1. 400 `BAD_REQUEST` when the body is not an object, `plate` is not a string that normalizes to a valid plate,
   `zone` is not one of the zones or `months` is not an integer from 1 to 12.
2. 409 `PLATE_HAS_PERMIT` when the plate already has a permit in this zone that is valid today or later (not
   cancelled, `valid_until` today or later). One plate may hold permits in different zones.

Otherwise the permit is issued: `validFrom` is today, `valid_until` the end of a `months` period from today,
`feeCents` the fee, `status` `"active"`. Answer 201: the permit object plus `"pin": "<six digits>"`.

### `GET /permits/:permitNo`

200 with the permit object (no PIN). 404 `NO_SUCH_PERMIT`.

### `DELETE /permits/:permitNo`: cancel

204 without a body; the permit's `status` becomes `"cancelled"` and it stops being valid at once. 404
`NO_SUCH_PERMIT`; cancelling a cancelled permit is 204 again.

## Kiosk

### `POST /kiosk/renewals`

Body `{ "permitNo": "P000123", "pin": "123456", "months": 1 }`. In this order:

1. 400 `BAD_REQUEST` when the body is not an object or `months` is not an integer from 1 to 12.
2. 403 `BAD_PIN` when there is no permit with this number and PIN. The kiosk shows "number or PIN wrong" and does
   not tell the two apart, so unknown permit numbers get the same answer.
3. 409 `CANCELLED` for a cancelled permit.

Otherwise the permit is extended. When it is valid today or later, the new period starts the day after
`valid_until`; when it has expired, the new period starts today (and `validFrom` stays as it was). `valid_until`
becomes the end of the new period. Answer 200
`{ "permitNo", "reg_no", "zone", "valid_until", "feeCents" }`, where `feeCents` is the fee of this renewal (the
permit's own `feeCents` does not change).

Every refused renewal (403 or 409) is logged with `logger.warn('kiosk renewal refused', fields)`; the fraud team
watches for permit numbers that come up often.

## Enforcement handhelds

### `POST /officer/checks`

Body `{ "plate": "...", "zone": "B" }`. 400 `BAD_REQUEST` when the body is not an object, the plate is not valid
after normalization or the zone is unknown. Of the plate's permits in that zone that are not cancelled, the one with
the latest `valid_until` decides:

- valid today: 200 `{ "reg_no", "zone", "valid": true, "valid_until" }`;
- expired: **410** `{ "error": "EXPIRED", "valid_until": "<its last day>" }`. This error body has the extra field,
  and the handhelds print it on the ticket;
- no such permit: 404 `{ "error": "NO_PERMIT" }`.

### `GET /officer/permits?zone=B`

400 `BAD_REQUEST` when `zone` is missing or unknown. 200 `{ "zone": "B", "count": n, "items": [ { "permitNo",
"reg_no", "valid_until" }, ... ] }`: the permits of the zone valid today, ordered by `valid_until` **descending**,
then by `reg_no` ascending.

### `GET /health`

200 `{ "ok": true }` (already in `src/server.js`).
