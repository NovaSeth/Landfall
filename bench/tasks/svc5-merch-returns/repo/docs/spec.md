# merchdesk: specification

merchdesk is the back-office API of our merchandise shop. Orders arrive from the storefront; customers use the API
(through the "My orders" pages) to see their orders and ask for exchanges, and shop staff use it to handle them.

## Running the service

`createApp(deps)` in `src/app.js` returns an `http.Server`; the caller decides when to listen.

| dependency | what it is |
| --- | --- |
| `db` | `createDb()` from `src/db.js`: asynchronous tables plus named locks (see the comment at the top of the file). |
| `auth` | `createAuth()` from `src/auth.js`. `auth.verify(token)` returns `{ id, role }` or `null`. |
| `clock` | `clock.now()`: the current time in milliseconds since the epoch. Every timestamp and every "today" comes from it. |
| `events` | `events.publish(type, data)` tells the warehouse system what happened (may return a promise). See *Events*. |
| `payments` | The payment provider's client (see below). Refunds have so far been made by hand in the provider's dashboard. |
| `logger` | `logger.info/warn/error(message, fields)`. Optional. |

### `payments`

`payments.refund({ paymentId, amount, currency, reference })` refunds `amount` (a decimal string, see *Money*) of the
payment `paymentId` and resolves to `{ refundId }`. It rejects when the provider refuses or cannot be reached; then
nothing was refunded. `reference` is our own reference for the refund (shown in the provider's dashboard). Every
call that resolves is a refund the shop pays for, so the same refund must never be requested twice.

## Conventions

**Users.** Every route except `GET /health` needs `Authorization: Bearer <token>` (otherwise 401). A token belongs to
a customer (`role: "customer"`, `id` is the customer id) or to a member of staff (`role: "staff"`). Customers only ever
see their own orders and their own requests; anything else does not exist for them (404, or for a reference in a body,
the same error as an unknown id). Staff see everything.

**Bodies.** JSON. A body that is missing (where the route needs one), larger than 32 KiB, not JSON or not an object is
a 400. Action routes (`.../approve`, `.../cancel`, ...) take an optional body.

**Errors** are problem details (RFC 9457), `content-type: application/problem+json`:
`{ "type": "https://merchdesk.example/problems/<kind>", "title", "status", "detail"? }`.

| status | kind | when |
| --- | --- | --- |
| 400 | `malformed-body` | the body is missing, too large, not JSON or not an object |
| 401 | `unauthenticated` | no valid token |
| 403 | `forbidden` | the user sees the resource but their role may not do this |
| 404 | `not-found` | no such route or resource (for this user) |
| 409 | `conflict` | not possible in the current state, or outside the allowed period |
| 422 | `validation` | the input breaks a rule; `errors` lists every problem |

A validation problem has `errors: [{ "pointer": "/quantity", "detail": "..." }]` for body fields (a JSON Pointer into
the body) and `{ "parameter": "perPage", "detail": "..." }` for query parameters. Nothing is stored when there is any.

**Money.** Amounts are decimal strings with exactly two decimals (`"16.99"`), always in the order's `currency`.
Computations are done in integer cents (`src/money.js`), never in floating point.

**Dates.** The shop is in Berlin: days are calendar days in `Europe/Berlin` (`src/dates.js`). Timestamps are ISO 8601
in UTC (`2026-11-02T09:30:00.000Z`) from the clock.

**Lists** use offset pagination: `?page=` (from 1, default 1) and `?perPage=` (1 to 50, default 20). The answer is
`{ "data": [...], "page", "perPage", "total" }`, newest first. A page beyond the end has empty `data`. Bad values are
a 422 with a `parameter` error. Lists of requests can be filtered with `?status=` (an unknown status is a 422).

**Events.** Every change of a request is published to the warehouse once it has happened:
`events.publish("<kind>.<event>", { id, orderId, lineId, quantity, at })`, where `kind` is the kind of request
(`exchange`), `event` its new status (`requested`, `approved`, `declined`, `cancelled`) and `at` the time of the change.

## Orders

Rows in the `orders` table, written by the storefront:

```
{ id, customerId, status, placedAt, deliveredAt, currency, paymentId, discount,
  lines: [{ lineId, sku, name, unitPrice, quantity }] }
```

`deliveredAt` is `null` until the parcel has been delivered. `discount` is an order-level discount (a voucher). The
API shows an order as `{ id, customerId, status, placedAt, deliveredAt, currency, lines, subtotal, discount, total }`,
where every line also has `paid`: what the customer actually paid for that line. The discount is spread over the
lines in proportion to their subtotals (`unitPrice` x `quantity`), in whole cents that add up to `total` exactly
(`paidCents()` in `src/modules/orders.js`). `paymentId` is internal and not shown.

| route | who | what |
| --- | --- | --- |
| `GET /orders` | everyone | the orders the user sees, paginated, newest `placedAt` first |
| `GET /orders/:id` | everyone | 200 the order |

## Exchanges

A customer swaps units of a delivered order line for another variant of the product:

```
{ id, orderId, lineId, quantity, newSku, reason, status, customerId, createdAt, decidedBy, decidedAt, declineReason }
```

| route | who | what |
| --- | --- | --- |
| `POST /exchanges` | customer | body `{ orderId, lineId, quantity, reason, newSku }` → 201, `status: "requested"` |
| `GET /exchanges` | everyone | the exchanges the user sees, paginated, `?status=` filter |
| `GET /exchanges/:id` | everyone | 200 the exchange |
| `POST /exchanges/:id/approve` | staff | requested → approved |
| `POST /exchanges/:id/decline` | staff | requested → declined; body `{ reason }` required, stored as `declineReason` |
| `POST /exchanges/:id/cancel` | the customer | requested → cancelled |

Rules:

- `orderId` must be an order the customer sees and `lineId` one of its lines (422 on `/orderId` or `/lineId`).
- `quantity` is a whole number of at least 1; `reason` text of 1 to 500 characters (trimmed); `newSku` an SKU
  (`A-Z`, `0-9`, `-`, 3 to 32 characters).
- The order must have been delivered, and the request made within 30 days of delivery: until the end of the 30th
  shop day after the delivery day (delivered on 4 October: until 3 November, 23:59:59 in Berlin). Otherwise 409.
- An exchange cannot take more units than the line has left: the line's quantity minus the units of its open
  exchanges (`requested` or `approved`). Otherwise 422 on `/quantity`. Declined and cancelled exchanges free their
  units again.
- Staff cannot create exchanges (403); customers cannot approve or decline (403). Decisions set `decidedBy` (the staff
  id) and `decidedAt`. An action in the wrong status is a 409.

## `GET /health`

No token. 200 `{ "ok": true }`.
