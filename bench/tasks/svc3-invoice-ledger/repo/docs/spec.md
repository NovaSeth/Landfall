# ledger: the invoices API

Tenants (our customers' companies) keep their sales invoices here. Two clients use the API every day and rely on it
exactly as it behaves today, including the parts that look odd:

- the **billing UI**, a single-page app used by the tenants' staff in their browsers, and
- the **accounting importer**, a desktop accounting package that downloads the CSV export. Its importer reads the file
  with the usual CSV rules (RFC 4180), with `;` as the separator.

This document is the contract. It describes the module as it runs today in `legacy/` (old router, old per-tenant
tables) and as it must keep behaving on the new app kit and document store.

## Running the service

`createServer(deps)` in `src/server.js` returns an `http.Server`; the caller decides when to listen.

| dependency | what it is |
| --- | --- |
| `db` | `createDb()` from `src/db.js`, the document store (see the comments in that file). All data lives there. One store holds the data of every tenant. |
| `apiKeys` | `createApiKeys()` from `src/api-keys.js`. `apiKeys.lookup(key)` returns `{ tenant, user, role }` for a key, or `null`. |
| `clock` | `clock.now()`: the current time in milliseconds since the epoch. Every date comes from it. |
| `logger` | `logger.info/warn/error(message, fields)`. Optional. |

The invoices module registers its routes on the app in `registerInvoices(app, deps)` (`src/invoices.js`).

## Authentication and roles

Every invoice route needs `Authorization: Bearer <api key>`. A missing or unknown key answers 401. A key belongs to one
user of one tenant and has a role: `clerk` keys may read and write, `viewer` keys may only read; a viewer key on a
route that writes (creating, changing, issuing or voiding an invoice) answers 403. A user works with their own
tenant's invoices.

## Errors

Every error is a JSON object `{ "error": "<CODE>", "detail": "<text for people>" }`; validation errors also carry
`"field"`. Clients switch on the status and the code, never on `detail`.

| status | code | when |
| --- | --- | --- |
| 400 | `BAD_JSON` | a route that takes a body got none, a body larger than 64 KiB, invalid JSON, or JSON that is not an object |
| 401 | `UNAUTHENTICATED` | missing or unknown API key |
| 403 | `FORBIDDEN` | a viewer key on a route that writes |
| 404 | `NOT_FOUND` | no such invoice |
| 409 | `LOCKED` | the invoice's status does not allow the change |
| 422 | `VALIDATION` | a field is invalid; `field` names it (see below) |
| 500 | `INTERNAL` | anything else went wrong |

Validation reports the first invalid field, checked in this order: `customer_name`, `customer_ref`, `currency`,
`due_date`, `note`, `lines`. Every problem inside the lines is reported as `field: "lines"`.

## The invoice

```json
{
  "id": "inv_3f9c...",
  "invoice_no": "2026/000042",
  "status": "draft",
  "customer_ref": "K-1043",
  "customer_name": "Hurtownia Wisła Sp. z o.o.",
  "currency": "PLN",
  "issue_date": "2026-11-02",
  "due_date": "2026-11-16",
  "note": "",
  "lines": [
    { "description": "Paper A4", "quantity": 3, "unit_price": "0.50", "vat_rate": 23, "net": "1.50", "vat": "0.35", "gross": "1.85" }
  ],
  "totals": { "net": "1.50", "vat": "0.35", "gross": "1.85" },
  "created_by": "user-anna"
}
```

These are exactly the fields of an invoice in every response, no more.

- `id`: an opaque string chosen by the service. Clients only pass it back.
- `invoice_no`: the year of `issue_date`, a slash, and the tenant's sequence number padded with zeros to six digits.
  Every tenant has its own sequence; it starts at 1, grows by one for every invoice created (drafts included) and
  never repeats. It does not restart with the year: the first invoice of 2027 after `2026/000042` is `2027/000043`.
- `status`: `draft` when created; `issued`; `void`.
- `customer_ref`: at most 64 characters; `""` when not given.
- `customer_name`: required, 1 to 200 characters, not only spaces.
- `currency`: `PLN` (the default), `EUR`, `USD` or `GBP`.
- `issue_date`: the UTC date of the clock when the invoice was created, `YYYY-MM-DD`.
- `due_date`: a real calendar date `YYYY-MM-DD`; when not given, `issue_date` plus 14 days. It may be any date.
- `note`: at most 1000 characters; `""` when not given (never `null`).
- `lines`: 1 to 100 lines, kept in the order given. On input a line is `{ description, quantity, unit_price, vat_rate }`:
  - `description`: 1 to 200 characters, not only spaces.
  - `quantity`: a whole JSON number from 1 to 1000000.
  - `unit_price`: a **string** of 1 to 7 digits, optionally followed by a dot and 1 or 2 digits (`"12"`, `"12.5"`,
    `"12.50"`). On output it always has two decimals (`"12.50"`).
  - `vat_rate`: `23` (the default), `8`, `5`, `0`, or the string `"zw"` (exempt). `"zw"` is echoed back as the string
    `"zw"` and taxed like 0.
- Line amounts: `net` = quantity × unit price; `vat` = net × rate / 100, **rounded half up to whole cents for each
  line**; `gross` = net + vat. `totals` are the sums of the lines' rounded `net`, `vat` and `gross`, never a VAT
  computed on the total. Every amount is a string with two decimals and a dot.

## Routes

### `POST /invoices` (writes)

Body: `customer_name`, `lines`, and optionally `customer_ref`, `currency`, `due_date`, `note`. Other fields in the
body are ignored. 201 with the invoice.

### `GET /invoices`

200 `{ "items": [ ...invoices ], "total": <number of matching invoices> }`, newest first (by sequence number,
highest first). Query parameters:

- `status`: only invoices with this status; a value other than `draft`, `issued` or `void` answers 422 with
  `field: "status"`.
- `limit`: page size, read as a decimal whole number. Missing, not a number, or less than 1 gives 20; more than 100
  gives 100.
- `offset`: how many matching invoices to skip. Missing, not a number or negative gives 0.

`total` counts every matching invoice, not only the page.

### `GET /invoices/export.csv`

200 `content-type: text/csv; charset=utf-8`, `content-disposition: attachment; filename="invoices.csv"`. One header
row and one row per invoice of the tenant that is **not void**, oldest first (by sequence number, lowest first),
every row ending with CRLF (the last one too). Columns, in this order:

`invoice_no;issue_date;due_date;customer_ref;customer_name;currency;net;vat;gross;status`

Dates are written `DD.MM.YYYY`; `net`, `vat` and `gross` are the invoice totals with a **decimal comma**
(`"1234,50"`). The header row is exactly the line above.

### `GET /invoices/:id`

200 with the invoice.

### `PATCH /invoices/:id` (writes)

Changes `customer_ref`, `customer_name`, `due_date` and `note` of a **draft**, with the same rules as on creation.
Any of the four may be left out. The billing UI sends back the whole invoice object it received (as `GET` returned
it), with the fields the user edited changed. 200 with the invoice. A non-draft answers 409 `LOCKED`.

### `POST /invoices/:id/issue` (writes)

No body. A draft becomes `issued`; 200 with the invoice. Any other status answers 409 `LOCKED`.

### `POST /invoices/:id/void` (writes)

No body. A draft or an issued invoice becomes `void`; 200 with the invoice. A void invoice answers 409 `LOCKED`.

### `GET /health`

200 `{ "ok": true }`, without authentication (already in place).
