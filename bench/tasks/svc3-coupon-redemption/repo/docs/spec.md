# promotions: the coupons API

Discount coupons for the shop. The back office creates coupons and refunds redemptions; the storefront checks a
code a customer typed in (a quote) and redeems it when the order is placed. Both clients rely on the API exactly as
it behaves today, including the parts that look odd. This document is the contract; it describes the module as it
runs in `legacy/` and as it must keep behaving on the new app kit and document store.

## Running the service

`createServer(deps)` in `src/server.js` returns an `http.Server`; the caller decides when to listen.

| dependency | what it is |
| --- | --- |
| `db` | `createDb()` from `src/db.js`, the document store (see the comments in that file). All data lives there; several instances of the service may share one database. |
| `apiKeys` | `createApiKeys()` from `src/api-keys.js`. `apiKeys.lookup(token)` returns `{ user, role }` or `null`. |
| `clock` | `clock.now()`: the current time in milliseconds since the epoch. Every time comes from it. |
| `logger` | `logger.info/warn/error(message, fields)`. Optional. |

The module registers its routes in `registerCoupons(app, deps)` (`src/coupons.js`).

## Callers

Every route needs `Authorization: Bearer <token>`; a missing or unknown token answers 401 `UNAUTHENTICATED`.

- The **storefront** calls the checkout routes with the token of the signed-in customer (role `customer`).
- The **back office** calls the back-office routes with a staff token (role `admin`).

In the old deployment the back-office routes were served by a second listener that only the office network could
reach. Now both kinds of routes are on one listener behind the public load balancer.

## Errors

Every error is `{ "code": "<CODE>", "message": "<text for people>" }`; `INVALID_FIELD` also carries `"field"`. (Yes,
the error key is `code`, like the coupon's; clients tell them apart by the status.)

| status | code | when |
| --- | --- | --- |
| 400 | `BAD_JSON` | a route that takes a body got none, an invalid one, or JSON that is not an object |
| 401 | `UNAUTHENTICATED` | missing or unknown token |
| 404 | `COUPON_UNKNOWN` | no coupon has this code |
| 404 | `REDEMPTION_UNKNOWN` | no redemption has this id |
| 409 | `COUPON_EXHAUSTED` | the coupon has been used `max_uses` times |
| 409 | `CODE_TAKEN` | creating a coupon with a code that exists |
| 409 | `ALREADY_REFUNDED` | refunding a redemption twice |
| 410 | `COUPON_EXPIRED` | the clock is at or past `expires_at` |
| 422 | `ORDER_TOO_SMALL` | `order_cents` is below the coupon's `min_order_cents` |
| 422 | `INVALID_FIELD` | a field is invalid; `field` names it |
| 500 | `INTERNAL` | anything else went wrong |

## Codes

A coupon code is 4 to 20 letters `A-Z` and digits. Wherever a code comes in (creating, the quote path, a redemption,
the back-office path) it is **normalized** first: upper-cased, with every space and hyphen removed, so `spring-10`,
`Spring 10` and `SPRING10` are one coupon. Responses always show the normalized code. A code that is not valid after
normalization is simply unknown (404 `COUPON_UNKNOWN`), except when creating a coupon (422 `INVALID_FIELD`, field
`code`).

When the back office creates a coupon without a code, the service picks one: 10 characters from the alphabet
`ABCDEFGHJKLMNPQRSTUVWXYZ23456789` (no `I`, `O`, `0` or `1`, since codes are printed on flyers and read aloud).
Codes for single-use coupons are handed to one customer each; nobody else should be able to use them.

## Discounts

- `percent` coupons: the discount is `order_cents × value / 100`, **rounded half up** to a whole cent.
- `fixed` coupons: the discount is `value` cents.
- The payment provider refuses payments under 100 cents, so the discount is cut so that at least 100 cents stay
  payable: `discount = max(0, min(discount, order_cents − 100))`. An order of 100 cents or less gets a discount of 0
  (the coupon still counts as used when redeemed).
- `payable_cents` = `order_cents` − `discount_cents`.

`order_cents` is a whole number of cents from 1 to 10000000000. The old checkout sends it as a JSON **string of
digits** (`"1999"`), newer clients as a JSON number; both are accepted. Anything else (fractions, signs, exponents,
spaces, other types) is 422 `INVALID_FIELD`, field `order_cents`.

## The coupon

```json
{ "code": "SPRING10", "kind": "percent", "value": 10, "max_uses": 1, "uses": 0, "expires_at": null, "min_order_cents": 0, "created_at": "2026-11-02T09:30:00.000Z" }
```

## The redemption

```json
{ "redemption_id": "rd_...", "code": "SPRING10", "order_id": "ORD-1001", "discount_cents": 250, "payable_cents": 2249, "refunded": false }
```

`redemption_id` is an opaque string chosen by the service.

## Checkout routes

### `POST /coupons/:code/quote`

Body `{ "order_cents" }`. 200 `{ "code", "discount_cents", "payable_cents" }` with what a redemption would give now.
A quote changes nothing. Checked in this order: `order_cents` (422 `INVALID_FIELD`), the code (404), expiry (410),
uses (409), `min_order_cents` (422 `ORDER_TOO_SMALL`).

### `POST /redemptions`

Body `{ "code", "order_id", "order_cents" }`. `order_id` is the shop's order number, a string of 1 to 64
characters. 201 with the redemption, and the coupon's `uses` grows by one.

Checked in this order: `order_id`, `code` (must be a string), `order_cents` (each 422 `INVALID_FIELD`), the code
(404), then **a repeated redemption**: when this order already redeemed this code, the answer is 200 with that first
redemption as it is now (also when it has been refunded, and whatever the coupon's state or the `order_cents` sent
now), and nothing changes. The storefront retries when a response is lost, so this must hold. Then expiry (410),
uses (409) and `min_order_cents` (422).

## Back-office routes

### `POST /coupons`

Body: `kind` (`"percent"` or `"fixed"`), `value` (a whole number: 1 to 100 for percent, 1 to 10000000 cents for
fixed), and optionally `code`, `max_uses` (1 to 1000000, default 1), `expires_at` (an ISO 8601 date-time with a time
zone, such as `2026-12-31T23:59:59Z` or `2026-12-31T23:59:59+01:00`, or `null`; default `null`, never expires) and
`min_order_cents` (0 to 10000000000, default 0). Validated in the order `code`, `kind`, `value`, `max_uses`,
`expires_at`, `min_order_cents`; then 409 `CODE_TAKEN` if the code exists. 201 with the coupon; `expires_at` is
returned in UTC with milliseconds (`2026-12-31T22:59:59.000Z`), `created_at` is the clock's time.

### `GET /coupons`

200 with a **bare JSON array** of every coupon, oldest `created_at` first, coupons created at the same time by code.

### `GET /coupons/:code`

200 with the coupon, or 404 `COUPON_UNKNOWN`.

### `DELETE /redemptions/:id`

Refunds a redemption: 200 with the redemption (now `refunded: true`), and the coupon's `uses` goes down by one, so
the use is available again. A refunded redemption answers 409 `ALREADY_REFUNDED`; an unknown id 404
`REDEMPTION_UNKNOWN`.

### `GET /health`

200 `{ "ok": true }`, without a token (already in place).
