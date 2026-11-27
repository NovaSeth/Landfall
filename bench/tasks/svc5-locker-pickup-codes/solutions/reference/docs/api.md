# Parcel room API

Harbour Court has a parcel room with 40 lockers, `L01` to `L40`. A courier puts a parcel into an empty locker and
registers it; the resident it is for gets a six-digit pickup code through the notifier (a text message in
production) and opens the locker with it at the kiosk in the parcel room.

There are three kinds of account, each with API keys: residents (`r-...`), couriers (`c-...`) and the kiosk
(`k-...`). A request authenticates with `Authorization: Bearer <key>`. docs/conventions.md describes errors,
responses and limits common to every route.

## Parcels

A parcel is `{ id, residentId, lockerId, carrier, status, depositedAt, collectedAt }`:

- `id`: `p_` and 16 lower-case hex digits.
- `status`: `waiting` (in its locker) or `collected`.
- `depositedAt`, `collectedAt`: ISO 8601 times from the clock; `collectedAt` is `null` while the parcel waits.

### `POST /parcels` (courier)

Body `{ "residentId": "r-...", "lockerId": "L07", "carrier": "DHL" }`. `residentId` is `r-` and 1 to 40 of `a-z`,
`0-9`, `-`; `lockerId` is `L` and two digits; `carrier` is 1 to 40 letters, digits, spaces, `.`, `&` or `-`, and
starts with a letter or digit.

- 201 with the parcel. The resident gets the message
  `Harbour Court parcel room: your parcel from <carrier> is in locker <lockerId>. Pickup code: <code>`.
- 409 `conflict` when another parcel is waiting in that locker.

### `GET /parcels` (resident)

- 200 `{ "parcels": [ ... ] }`: the resident's own parcels, waiting and collected, oldest first.

### `GET /parcels/:id` (resident)

- 200 with the parcel when it is the resident's own; 404 `not_found` otherwise.

### `POST /parcels/:id/new-code` (resident)

No body. For a resident who lost the code of one of their waiting parcels.

- 200 with the parcel. A new code replaces the old one, which stops working at once, and the resident gets the
  message `Harbour Court parcel room: your parcel from <carrier> is in locker <lockerId>. New pickup code: <code>
  (the previous code no longer works)`.
- 404 `not_found` for an unknown parcel and for another resident's.
- 409 `conflict` when the parcel has been collected.
- 429 `rate_limited` after three new codes for the parcel within an hour; nothing is sent.

## Kiosk

### `POST /kiosk/collect` (kiosk)

Body `{ "lockerId": "L07", "code": "482913" }`; `code` is six digits.

- 200 `{ "parcelId", "lockerId", "opened": true }` when `code` is the current code of the parcel waiting in that
  locker. The parcel becomes `collected` and the locker is empty again. A code works once.
- 403 `forbidden` for any other code, also for an empty locker.
- 429 `rate_limited` after five wrong codes for one locker within 15 minutes: the locker stays locked, also for the
  right code, until the oldest of those five is 15 minutes old. Opening a locker clears its count.

## `GET /health` (public)

- 200 `{ "ok": true }`.
