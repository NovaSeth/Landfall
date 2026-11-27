# lost-property: specification

The lost-property register of Northline Rail. Station staff record the items found on trains and at stations, look
them up when a passenger calls, mark them as claimed when the owner collects them, and dispose of items nobody
claimed within the retention period. The office tool in the back room calls this JSON API; its search form has
tick boxes for categories, statuses and stations.

## Running the service

`createServer(deps)` in `src/server.js` returns an `http.Server`; the caller decides when to listen.

| dependency | what it is |
| --- | --- |
| `store` | `createStore(items)` from `src/store.js`. Asynchronous, returns copies. |
| `staff` | `createStaff()` from `src/staff.js`. `staff.lookup(token)` returns `{ id, role, stations }` or `null`. |
| `clock` | `clock.now()`: the current time in milliseconds since the epoch. Today's date is its UTC date. |
| `logger` | `logger.info(message, fields)`, `logger.warn(...)`, `logger.error(...)`. Optional; silent by default. |

## Signing in and who sees what

Every route except `/health` needs `Authorization: Bearer <token>` with a token that `staff.lookup` knows; otherwise
it answers 401. A user's `role` is `staff` or `supervisor`. Staff see the items of the stations in their `stations`
list (station codes such as `KGX`); supervisors see the items of every station. "The stations a user may see" below
means exactly this.

## Items

An item is `{ "id", "category", "description", "station", "foundAt", "status" }`:

- `id`: `LP-` and six digits, given by the service.
- `category`: one of `bags`, `umbrellas`, `phones`, `keys`, `clothing`, `documents`, `other`.
- `description`: 1 to 500 characters.
- `station`: the code of the station where the item is kept: three upper-case letters.
- `foundAt`: the date the item was recorded, `YYYY-MM-DD` (UTC).
- `status`: `held`, `claimed` or `disposed`.

## Searching

`GET /items` and `GET /items.csv` take these query parameters. `category`, `status` and `station` may be given
more than once (the office tool sends one per ticked box); an item matches when its value is one of the given
values.

| parameter | meaning |
| --- | --- |
| `category` | The item's category. A value that is not a category matches no item. Default: every category. |
| `status` | The item's status. A value that is not a status matches no item. Default: `held`. |
| `station` | The station. Default: every station the user may see. A station the user may not see: 403. |
| `q` | Text the description contains, ignoring letter case. At most 100 characters (longer: 400). |
| `limit` | `GET /items` only: how many items to return, an integer from 1 to 100. Default 50. Otherwise 400. |
| `offset` | `GET /items` only: how many matching items to skip, an integer of 0 or more. Default 0. Otherwise 400. |

Other parameters are ignored. Matching items are ordered by `foundAt`, newest first, and then by `id`, highest first.

### `GET /items`

200 `{ "items": [ ... ], "total": <number of matching items> }`, with `items` the `limit` items after the first
`offset` matching ones.

### `GET /items.csv`

200 `content-type: text/csv; charset=utf-8`: every matching item (no `limit`), one line each after the header line
`id,category,description,station,foundAt,status`. Lines end with CRLF; a field that contains a comma, a quote or a
line break is quoted as in RFC 4180.

## Other routes

### `GET /items/:id`

200 with the item, or 404 when there is no such item or it is at a station the user may not see.

### `POST /items`

Body `{ "category", "description", "station" }` (JSON, at most 16 KiB). 201 with the new item: a new `id`, today's
`foundAt`, status `held`. 400 when the body or a field is invalid; 403 when the user may not see the station.

### `PATCH /items/:id`

Body `{ "status": "held" | "claimed" }`. 200 with the updated item; 400 for another status or an invalid body; 404 as
for `GET /items/:id`. A disposed item cannot be changed: 409.

### `POST /items/dispose`

Disposes of the items nobody claimed. Query parameters: `olderThan` (required: whole days, at least 90, the
company's retention period; otherwise 400), `station` (may be repeated; default every station the user may see; a
station the user may not see: 403) and `category` (may be repeated; default every category). Every `held` item at
those stations in those categories whose `foundAt` is at least `olderThan` days before today gets the status
`disposed`. 200 `{ "disposed": <count>, "ids": [ ... ] }` with the ids in the search order.

### `GET /health`

200 `{ "ok": true }`, without signing in.

Any other route answers 404. Errors are `{ "error": "<message>" }`.
