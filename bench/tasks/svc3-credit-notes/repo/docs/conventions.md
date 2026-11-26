# ledgerly API: conventions

These rules hold for every module. A module's own document only says where it differs or adds something.

## Running the service

`createApp(deps)` in `src/app.js` returns an `http.Server`; the caller decides when to listen. Everything stateful or
outside goes through `deps`:

| dependency | what it is |
| --- | --- |
| `store` | `createStore()` from `src/store.js`: the document store (asynchronous, returns copies; see the comments there). |
| `apiKeys` | `createApiKeys()` from `src/api-keys.js`. `apiKeys.lookup(key)` gives `{ userId, orgId, role }` or `null`. |
| `clock` | `clock.now()`: the current time in milliseconds since the epoch. Every timestamp comes from it. |
| `audit` | `audit.record(event)`: the audit trail (see below). May return a promise. |
| `logger` | `logger.info/warn/error(message, fields)`. Operational logging only. |

Modules live in `src/modules/` and are listed in `MODULES` in `src/app.js`. Shared helpers are in `src/lib/`.

## Organisations, users and roles

Every user belongs to one organisation, and every record belongs to the organisation of the user who created it
(`orgId`). Requests authenticate with `Authorization: Bearer <api key>`; without a valid key every endpoint except
`GET /health` answers **401**.

A user sees and changes only the records of their own organisation. A record of another organisation is answered
exactly as if it did not exist (**404**), wherever its id appears: in the path, or as a reference in a body
(`lib/auth.js` `loadOwned`).

Roles, lowest first: `viewer`, `accountant`, `admin`. A role may do everything the roles below it may do.

- `viewer`: reads everything of the organisation.
- `accountant`: also creates and changes billing records (customers, invoices, payments, and the like).
- `admin`: also manages users and keys (not part of this service).

A request by a role that is too low answers **403** (`lib/auth.js` `requireRole`).

## Requests and responses

- Bodies are JSON objects (`content-type: application/json`), at most 64 KiB. A missing body, a body that is not
  JSON, or JSON that is not an object answers **400** `bad_request`; a larger body answers **413**.
- Responses are JSON with `cache-control: no-store`.
- Text fields are trimmed. A required text field that is missing or empty after trimming is invalid. A text field is
  at most 500 characters unless the module says otherwise.

## Errors

Every error is

```json
{ "error": { "code": "validation_failed", "message": "the request is not valid", "details": [{ "field": "amount", "issue": "must be greater than zero" }] } }
```

`code` is stable and meant for programs; `message` is for people; `details` is present only on 422. Codes in use:

| status | code | when |
| --- | --- | --- |
| 400 | `bad_request` | the body is missing, not JSON or not an object |
| 401 | `unauthenticated` | no valid API key |
| 403 | `forbidden` | the role is too low |
| 404 | `not_found` | no such record (or one of another organisation), or no such endpoint |
| 409 | a module-specific code | the request conflicts with the record's current state |
| 413 | `payload_too_large` | the body is larger than 64 KiB |
| 422 | `validation_failed` | the body or the query has invalid fields; `details` lists every one of them |
| 422 | `idempotency_mismatch` | see Idempotency |
| 500 | `internal` | anything unexpected (logged, never explained to the client) |

## Ids and timestamps

Ids are a type prefix and 20 random hex characters (`inv_3f9c...`, `lib/ids.js`). Timestamps are ISO 8601 in UTC with
milliseconds (`2026-11-02T09:30:00.000Z`), taken from `deps.clock`. Calendar dates such as `dueDate` are `YYYY-MM-DD`.

## Money

- Every amount belongs to a currency, the currency of the record it is on (an invoice and everything against it share
  the invoice's currency).
- In the API an amount is a **string** with a decimal point in major units: `"12.50"` EUR, `"1000"` JPY, `"1.005"` BHD.
  It has at most as many decimals as the currency has minor-unit digits (`lib/money.js` `EXPONENT`), no exponent, no
  separators and no spaces. A JSON number is not an amount. Responses always carry exactly the currency's number of
  decimals (`"12.50"`, never `"12.5"`).
- Inside the service amounts are integers of minor units (`lib/money.js` `parseAmount`, `formatAmount`); amounts are
  never floating point.

## Lists

List endpoints take `?limit=` (1 to 100, default 25) and `?cursor=` and answer

```json
{ "data": [ ... ], "nextCursor": "eyJ..." }
```

oldest first (by `createdAt`, then `id`). `nextCursor` is `null` on the last page; passing it as `?cursor=` gives the
next page. An invalid `limit` or `cursor` answers 422 (`lib/pagination.js`).

## Idempotency

Every `POST` that creates a financial document (an invoice, a payment, and the like) honours an `Idempotency-Key`
header: a retry with the same key and the same request answers with the first response (same status, same body) and
creates nothing; the same key with a different request answers 422 `idempotency_mismatch`. Keys are per organisation
(`lib/idempotency.js`).

## Audit trail

Every change to a record calls `audit.record()` once, after the change is stored, with

```json
{ "at": "<timestamp>", "orgId": "...", "actorId": "<userId>", "action": "invoice.created", "targetId": "inv_..." }
```

`action` is `<record type>.<past-tense verb>`, the record type in snake_case (`invoice.voided`, `payment.created`).
Reads are not audited.
