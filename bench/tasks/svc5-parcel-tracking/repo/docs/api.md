# Boxwell tracking API

Anyone with a tracking number can follow a parcel. Merchants register parcels, and depot scanners record what
happens to them. The public tracking site, the merchants' shop plugins, the scanners and the CDN in front of the
site depend on the behaviour below, the odd parts included. It must stay exactly as it is.

## Tracking numbers

A tracking number is `BX` followed by 10 digits, for example `BX4821937750`. People type them from labels, so
case does not matter and spaces anywhere are ignored: `bx 4821 9377 50` is the same parcel. Answers always show the
number in its canonical form (upper case, no spaces). In a path, the number is URL-encoded (`bx%204821...`).

Something that is not a tracking number after removing spaces and upper-casing is treated like an unknown number.
It answers 404, never 400.

## Status codes

The status of a parcel is the code of its latest event, or `REG` when it has no events yet. These codes date from
the first scanners and are kept as they are:

| code | text |
| --- | --- |
| `REG` | Registered |
| `ARR` | Arrived at depot |
| `DEP` | Left depot |
| `OFD` | Out for delivery |
| `ATT` | Delivery attempted |
| `DLV` | Delivered |
| `RTS` | Returned to sender |

## Errors

JSON errors are `{ "error": "<message>", "code": <code> }`. For an unknown parcel the code is the number `44`, not a
string: the shop plugins were written against the first version and test `code === 44`. All other errors have
string codes: `BAD_REQUEST` (400), `UNAUTHENTICATED` (401), `FORBIDDEN` (403), `NOT_FOUND` (404, unknown route),
`TOO_LARGE` (413) and `INTERNAL` (500).

## Public routes (no authentication)

### `GET /track/:tracking?postcode=<postcode>`

200 JSON:

```json
{
  "tracking": "BX4821937750",
  "status": "OFD",
  "status_text": "Out for delivery",
  "events": [ { "at": "2026-11-02T06:10:00.000Z", "code": "ARR", "text": "Arrived at depot", "depot": "Leeds North" } ],
  "detail": null
}
```

- `events`: the parcel's events, oldest first, each with exactly `at`, `code`, `text` and `depot`.
- `detail`: `null`, unless `postcode` matches the recipient's postcode (five digits, with spaces ignored). Then it is
  `{ "recipient", "window", "note" }`:
  - `recipient`: the recipient's initials, the first letter of each part of the name upper-cased and followed by a
    dot, separated by spaces (`Jane q. Smith` gives `J. Q. S.`);
  - `window`: the delivery window of the latest event that has one (`"13:00-15:00"`), or `null`;
  - `note`: the driver's note of the latest event that has one, or `null`.
- A postcode that does not match gives exactly the answer without a postcode. There is no "wrong postcode" error,
  so that the site does not tell anyone they were close.
- An answer with `detail: null` carries `Cache-Control: public, max-age=60`. The CDN caches these answers and the
  site's traffic depends on it.
- 404 `{ "error": "no such parcel", "code": 44 }` for an unknown number.

### `GET /track/:tracking/page?postcode=<postcode>`

The same information as an HTML page (`text/html; charset=utf-8`) for people. It shows the tracking number, the
status text, and the events oldest first, each with its time written as `2026-11-02 06:10 UTC`, its text and
its depot. It has a form (method GET, field `postcode`) to enter the postcode, prefilled with the postcode given,
if any. When the postcode matches, it also shows the recipient's initials, the delivery window and the driver's
note, if there are any.

For an unknown number it answers 404 with an HTML page that says no parcel was found for the number, as it was
entered.

## Merchant routes

`Authorization: Bearer <token>`; `auth.identify(token)` gives `{ kind: 'merchant', merchantId }` or
`{ kind: 'depot', depotId }`. A missing header, a header that is not `Bearer <token>`, or an unknown token answers
401 `UNAUTHENTICATED`. A depot token on a merchant route answers 403 `FORBIDDEN`.

### `POST /parcels`

Body `{ "recipient": { "name", "phone", "email", "street", "city", "postcode" } }`. Every field is a string:
`name` of 1 to 100 characters, `phone` 1 to 30, `email` 1 to 254, `street` 1 to 200, `city` 1 to 100, none of them
blank, and `postcode` five digits (spaces are allowed and dropped).

- 201 `{ "tracking": "BX4821937750" }`: a new parcel with status `REG`, no events, and a new tracking number.
- 400 `BAD_REQUEST` otherwise.

### `GET /parcels/:tracking`

For the merchant who registered the parcel: 200
`{ "tracking", "createdAt", "recipient": { all six fields }, "status", "events": [ same shape as above ] }`.
For any other merchant, and for an unknown number, it answers 404 with code `44`.

## Depot routes

### `POST /parcels/:tracking/events`

Depot tokens only; a merchant token answers 403 `FORBIDDEN`. Body:

- `code`: one of `ARR`, `DEP`, `OFD`, `ATT`, `DLV`, `RTS` (not `REG`);
- `depot`: the depot's name, a string of 1 to 60 characters;
- `note` (optional): the driver's note, a string of at most 200 characters, or `null`;
- `window` (optional): a delivery window `HH:MM-HH:MM`, or `null`;
- `gps` (optional): `{ "lat", "lon" }`, where the scanner was (numbers, latitude within ±90, longitude within
  ±180), or `null`. It is kept for the operations team.

The event is recorded with the time from the clock and the scanner's `depotId`.

- 201 `{ "tracking", "status" }`, where `status` is the code just recorded.
- 400 `BAD_REQUEST` for an invalid body; 404 with code `44` for an unknown number.

### `GET /health`

200 `{ "ok": true }`, no authentication.
