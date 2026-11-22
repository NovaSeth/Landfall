# Billing portal API — specification

The billing portal is the back end our tenant companies use to keep a list of their customers, issue VAT invoices
to them in PLN, print invoices, export them for their accountants and learn when an invoice has been paid.
Payments are collected by an external payment provider, which reports them to us through a webhook.

## Running the service

`src/server.js` exports `createServer(deps)`, which returns a Node `http.Server` that is not yet listening. Every
dependency is passed in:

| dependency | interface |
| --- | --- |
| `store` | the database client, see *Store* below |
| `tenants` | `tenants.authenticate(apiKey)` returns the tenant `{ id, name }` that owns the API key, or `null` |
| `clock` | `clock.now()` returns the current time in milliseconds since the epoch |
| `config` | `{ webhookSecret }`: the signing secret shared with the payment provider (empty until the provider integration is set up for a deployment) |
| `logger` | `{ info(message, fields), warn(message, fields), error(message, fields) }`; optional |

### Store

The store is asynchronous, like a database client. Several instances of the service may run at the same time
against one store, and each instance serves many requests concurrently. Every call is one round trip to the
database (between 1 and 5 ms in production).

| call | result |
| --- | --- |
| `get(key)` | the value stored under `key`, or `undefined` |
| `getMany(keys)` | an array with the value (or `undefined`) for each key, in the same order, in one round trip |
| `set(key, value)` | stores the value |
| `update(key, fn)` | atomically replaces the value under `key` with `fn(current)` and resolves to the new value. `current` is `undefined` for a missing key; `fn` is synchronous; returning `undefined` deletes the key. If `fn` throws, nothing changes and the call rejects with that error. Concurrent updates of one key, from any instance, apply one after another. |
| `list(prefix)` | the keys that start with `prefix`, sorted |

Keys are strings; values are JSON values. The store keeps and returns copies: changing a returned object changes
nothing in the store. `src/store.js` is an in-memory implementation for tests and local runs.

## Conventions

- Requests and responses are JSON (`content-type: application/json`) unless stated otherwise. Request bodies are
  at most 64 KiB.
- Errors answer `{ "error": "<message>" }` with the status given below.
- Every route except `GET /health` and `POST /webhooks/payments` requires the header `X-Api-Key`. A missing or
  unknown key answers **401**. The key identifies the tenant; the tenant is the company that issues the invoices.
- Each tenant sees and uses only its own customers and invoices. An id that belongs to another tenant is treated
  exactly like an id that does not exist.
- Ids are opaque strings chosen by the service.

### Amounts

- Quantities and money amounts travel as JSON **strings** in plain decimal notation with a dot as the separator,
  for example `"2"`, `"1.5"`, `"-19.99"`. Money amounts in responses always have exactly two decimals (`"246.00"`).
- A **quantity** is greater than 0, has at most three decimals and is at most `100000`.
- A **unit price** has at most two decimals and lies between `-1000000.00` and `1000000.00`. A negative unit price
  is a discount or correction line.
- A **VAT rate** is a JSON number, one of `23`, `8`, `5`, `0` (percent).
- Calculations are exact decimal arithmetic. Rounding is always to the grosz (0.01 PLN), halves away from zero:
  `0.125` becomes `0.13` and `-0.125` becomes `-0.13`.
  1. A line's `net` is `quantity × unitPrice`, rounded.
  2. Lines are grouped by VAT rate. For each rate, `net` is the sum of the line nets with that rate, `vat` is that
     `net × rate / 100`, rounded, and `gross` is `net + vat`.
  3. The invoice `totals` are the sums of `net`, `vat` and `gross` over the rates.

Example: lines `2 × 100.00` at 23 %, `0.5 × 1.00` at 23 % and `0.5 × 1.00` at 23 % give line nets `200.00`, `0.50`,
`0.50`; the 23 % group has net `201.00`, VAT `46.23`, gross `247.23`, and so do the totals.

### Invoice numbers

An invoice number has the form `INV/<n>/<MM>/<YYYY>`: `MM` (two digits) and `YYYY` are the month and year of the
issue date, and `n` (no leading zeros) counts the tenant's invoices issued in that month, starting at 1. Within a
tenant and month the numbers are consecutive, with no gaps and no repeats (Polish VAT law requires it). The issue
date is the current date of `clock`, in UTC.

## Routes

### `GET /health`

200 `{ "ok": true }`.

### `POST /customers`

Body `{ "name": "Kowalski i Wspólnicy sp.j." }`. `name` is a string of 1 to 200 characters.

- 201 with the customer `{ "id": "...", "name": "..." }`.
- 400 when the body or the name is not valid.

### `GET /customers`

200 `{ "customers": [ { "id": "...", "name": "..." }, ... ] }` with all customers of the tenant, oldest first.

### `POST /invoices`

Issues an invoice dated today to one of the tenant's customers.

```json
{
  "customerId": "c-...",
  "lines": [
    { "description": "Hosting, November", "quantity": "1", "unitPrice": "100.00", "vatRate": 23 },
    { "description": "Discount", "quantity": "1", "unitPrice": "-10.00", "vatRate": 23 }
  ],
  "paymentUrl": "https://pay.example.com/checkout/abc123"
}
```

- `lines`: 1 to 100 lines. `description` is a string of 1 to 200 characters; `quantity`, `unitPrice` and `vatRate`
  as described under *Amounts*.
- `paymentUrl` (optional): the link to the payment provider's hosted payment page for this invoice.
- 201 with the invoice (below).
- 400 when the body is not valid.
- 422 when `customerId` does not name one of the tenant's customers.

The invoice:

```json
{
  "id": "...",
  "number": "INV/7/11/2026",
  "issueDate": "2026-11-30",
  "customerId": "c-...",
  "customerName": "Kowalski i Wspólnicy sp.j.",
  "currency": "PLN",
  "lines": [
    { "description": "Hosting, November", "quantity": "1", "unitPrice": "100.00", "vatRate": 23, "net": "100.00" },
    { "description": "Discount", "quantity": "1", "unitPrice": "-10.00", "vatRate": 23, "net": "-10.00" }
  ],
  "vatSummary": [ { "rate": 23, "net": "90.00", "vat": "20.70", "gross": "110.70" } ],
  "totals": { "net": "90.00", "vat": "20.70", "gross": "110.70" },
  "paymentUrl": "https://pay.example.com/checkout/abc123",
  "paid": "0.00",
  "status": "unpaid"
}
```

`vatSummary` has one entry per rate used on the invoice, highest rate first. `customerName` is the customer's name
when the invoice was issued. `paymentUrl` is `null` when none was given. `paid` is the sum of the payments
received so far; `status` is `"paid"` once `paid` reaches `totals.gross`, otherwise `"unpaid"`.

### `GET /invoices/:id`

200 with the invoice; 404 when the tenant has no such invoice.

### `GET /invoices/:id/html`

The printable invoice: 200 with `content-type: text/html; charset=utf-8`, a complete HTML document showing the
number, the issue date, the seller (the tenant's name), the buyer (`customerName`), a table of the lines
(description, quantity, unit price, VAT rate, net), the VAT summary, the totals and the status. When the invoice
has a `paymentUrl` and is unpaid, the page shows a "Pay online" link to it. 404 when the tenant has no such invoice.

### `GET /invoices/export.csv`

All invoices of the tenant for the accountant's spreadsheet: 200 with `content-type: text/csv; charset=utf-8`.
The first row is exactly `number,issueDate,customer,net,vat,gross,status`; then one row per invoice in the order
they were issued, with `customer` being `customerName` and the amounts taken from `totals`. The file follows
RFC 4180.

### `POST /webhooks/payments`

Called by the payment provider; it does not use `X-Api-Key`. The body is one event:

```json
{ "id": "evt_8f3a...", "type": "payment.succeeded", "invoiceId": "...", "amount": "110.70", "currency": "PLN" }
```

- The provider signs every delivery: the header `X-Signature` carries the HMAC-SHA256 of the raw request body,
  keyed with `config.webhookSecret`, as lowercase hex. A delivery whose signature does not match answers 401 and
  changes nothing.
- A `payment.succeeded` event adds `amount` to the invoice's `paid`. Each event has a unique `id`. The provider
  repeats a delivery until it gets a 2xx answer.
- Events of other types, and events for invoices that do not exist, answer 200 and change nothing.
- 200 `{ "received": true }` when the event has been handled; 400 when a correctly signed body is not a valid event.
