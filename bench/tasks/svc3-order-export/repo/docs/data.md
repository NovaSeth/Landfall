# Stored records

The storefront writes customers and orders; the back office reads them. Collections in the store:

## `shops`

```json
{ "id": "shop-1", "slug": "north-coffee", "name": "North Coffee Roasters", "currency": "EUR", "timeZone": "Europe/Berlin" }
```

`slug` is lower-case letters, digits and dashes.

## `customers`

```json
{ "id": "cus-…", "shopId": "shop-1", "name": "Jane Doe", "email": "jane.doe@example.com", "phone": "+49 30 1234567",
  "createdAt": "2026-03-14T08:12:00.000Z", "lifetimeValueCents": 18450 }
```

`name` is what the customer typed at checkout. `phone` may be null.

## `orders`

```json
{ "id": "ord-…", "shopId": "shop-1", "number": "NC-10042", "customerId": "cus-…",
  "placedAt": "2026-11-01T17:45:10.000Z", "status": "paid",
  "items": [{ "sku": "BEAN-ETH-250", "title": "Ethiopia Guji 250 g", "quantity": 2, "unitPriceCents": 1290 }],
  "totalCents": 2580,
  "shipping": { "name": "Jane Doe", "line1": "Hauptstr. 1", "city": "Berlin", "postcode": "10115", "country": "DE" },
  "note": "Please ring twice" }
```

- `status`: `pending`, `paid`, `shipped`, `cancelled` or `refunded`.
- `totalCents` is what the customer paid, in the shop's currency.
- `shipping` and `note` are typed by the customer at checkout; `note` may be null.
