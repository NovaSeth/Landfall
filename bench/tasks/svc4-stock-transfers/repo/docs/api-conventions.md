# API conventions

All modules of the inventory service behave alike. New modules follow these rules unless their own page says
otherwise.

## Shape

- JSON in and out, field names in `snake_case`, ids are strings with a prefix (`adj_…`, `mov_…`, warehouses
  `wh_…`). SKUs are upper-case letters, digits and dashes (`TSHIRT-M`).
- Timestamps are ISO 8601 UTC with milliseconds (`2026-11-02T09:30:00.000Z`) and come from `deps.clock`.
- Quantities and deltas are whole numbers of units.

## Authentication and warehouse roles

Every route except `GET /health` needs `Authorization: Bearer <token>`; without a valid one the answer is 401
`unauthorized`.

A user holds at most one role per warehouse: `viewer` reads, `operator` reads and changes stock. There is no global
role. A warehouse in which the caller has no role does not exist for them: 404 `not_found`, also when it is named in a
request body, and nothing about it appears in any list. A viewer who tries to change stock gets 403 `forbidden`
(logged with `logger.warn`). Changing stock in a closed warehouse is 409 `warehouse_closed`; reading it still works.
`src/access.js` implements these rules.

## Errors

```json
{ "error": { "code": "validation_failed", "message": "the request is not valid",
             "details": [{ "field": "delta", "issue": "must_be_integer" }] } }
```

| status | code | when |
| --- | --- | --- |
| 400 | `malformed_body` | The body is missing, larger than 64 KiB, not JSON, or not a JSON object. |
| 400 | `validation_failed` | Fields are missing, of the wrong type, out of range or unknown. `details` lists every problem as `{ field, issue }`. |
| 401 | `unauthorized` | No valid token. |
| 403 | `forbidden` | The caller has a role in the warehouse but not the one the action needs. |
| 404 | `not_found` | No such route or record, or one the caller may not see. |
| 405 | `method_not_allowed` | The path exists, the method does not. |
| 409 | `insufficient_stock` | The change would take a warehouse's stock of a SKU below zero. Stock never goes negative. |
| 409 | `warehouse_closed` | Stock of a closed warehouse cannot change. |
| 409 | `invalid_state` | The record's status does not allow this action. |
| 409 | `request_in_progress` | An earlier request with the same `Idempotency-Key` is still running. |
| 422 | `idempotency_key_reused` | The `Idempotency-Key` was used before with a different body. |
| 500 | `internal` | Anything unexpected; always the same message, the details go to the log. |

## Bodies

Bodies are strict: every field a route takes is listed on its page, and a field that is not listed is a validation
error with issue `unknown`. Validation goes through `validate(body, schema)` in `src/validate.js`. A `sku` that is
not in the catalogue is a validation error with issue `unknown_sku`. Free text (`reason`, `note`) is at most 500
characters and stored trimmed.

## Idempotency

Every POST that changes stock accepts an `Idempotency-Key` header (1 to 100 visible ASCII characters). The key belongs
to the caller: the same key sent by another user is a different key. A repeated request with the same key and the
same body gets the first answer again (same status, same body) and changes nothing; with a different body it is 422
`idempotency_key_reused`. `idempotent(ctx, run)` in `src/idempotency.js` does all of this.

## The movement ledger

Every change of a warehouse's stock writes one movement for that warehouse and SKU in the same request:
`{ id, warehouse_id, sku, delta, source, source_id, created_at }`, where `source` names the module (`adjustment`, …)
and `source_id` the record that caused it. Summing a warehouse's movements for a SKU always gives its stock.

## Lists

Lists answer `{ "data": [...], "next_page_token": "…" | null }`, newest first (`created_at`, then `id`, descending).

- `page_size`: 1 to 200, default 50.
- `page_token`: the `next_page_token` of the previous page; it is opaque. A token the list did not give out is a
  validation error on `page_token`.
- Filters (`warehouse_id`, `status`, `sku`) take one value; repeating one or giving a value outside its set is a
  validation error. Filtering on a warehouse the caller has no role in is 404.
