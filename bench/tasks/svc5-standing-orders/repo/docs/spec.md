# ledgerline: specification

ledgerline is the online-banking API of a retail bank: customers see their accounts and send payments. Transfers go
to the clearing system through the bank's transfer gateway.

## Running the service

`createApp(deps)` in `src/app.js` returns an `http.Server`; the caller decides when to listen.
`createScheduler(deps)` in `src/scheduler.js` returns `{ runDue }`; operations call `runDue()` several times a day
and again after an outage. Both get the same dependencies:

| dependency | what it is |
| --- | --- |
| `db` | `createDb()` from `src/db.js`: asynchronous tables (see the comment at the top of the file). |
| `auth` | `createAuth()` from `src/auth.js`. `auth.verify(token)` returns the customer's user id or `null`. Only the app uses it. |
| `clock` | `clock.now()`: milliseconds since the epoch. Every timestamp and every bank day comes from it. |
| `bank` | The transfer gateway (see below). |
| `logger` | `logger.info/warn/error(message, fields)`. Optional. |

### `bank`

`bank.submit({ endToEndId, debtorIban, creditorIban, creditorName, amount, currency, reference })` hands one credit
transfer to the clearing system and resolves to `{ transferId }`. It rejects when the transfer was refused or the
gateway could not be reached; then nothing was debited. `endToEndId` is our identifier of the transfer, at most 35
characters, and must be unique for every transfer we ever submit (the clearing system and the customer's statement
use it). Every call that resolves moves money.

## Conventions

**Customers and accounts.** Every route except `GET /health` needs `Authorization: Bearer <token>` (otherwise 401).
Accounts live in the `accounts` table (copied from the core banking system):
`{ id, iban, currency, status: "open" | "closed", dailyLimit, holders: [{ userId, role }] }`. A holder is an `owner`
(may move money) or a `viewer` (may only look). An account the customer does not hold does not exist for them (404),
and neither does anything under it. A viewer who tries to change something gets 403. Holders and status change in the
core system at any time.

**Errors** are `{ "error": { "type", "message", "param"? } }`:

| status | type | when |
| --- | --- | --- |
| 400 | `invalid_request` | the body is not a JSON object, or a field is invalid; `param` names the first invalid field |
| 401 | `authentication_required` | no valid token |
| 403 | `permission_denied` | the customer's role on the account does not allow this |
| 404 | `not_found` | no such route or resource for this customer |
| 409 | `conflict` | not possible in the current status (also: the account is closed) |
| 409 | `idempotency_mismatch` | an `Idempotency-Key` reused with a different body |
| 422 | `daily_limit_exceeded` | the account's daily limit would be exceeded |
| 502 | `bank_unavailable` | the gateway refused or could not be reached; nothing was debited |

Validation reports one problem at a time: the first invalid field, in the order the route lists its fields.

**Amounts** are decimal strings in the account currency, `"125"`, `"125.5"` or `"125.50"`, at least `0.01`; answers
always show two decimals (`"125.50"`). Nothing else is an amount: no numbers, exponents, signs, spaces or more than
two decimals. `currency` must be the account's. Arithmetic is done in integer cents (`src/banking.js`).

**IBANs** must have valid check digits; spaces are allowed on input, answers show the compact form.

**Bank days.** The bank is in Warsaw: "today" and every date is the calendar date in `Europe/Warsaw`. Dates are
`YYYY-MM-DD`; timestamps ISO 8601 in UTC.

**Daily limit.** What an account sends out on one bank day must not exceed its `dailyLimit` (`src/modules/limits.js`).
A single transfer larger than the limit is refused when it is set up (422).

**Idempotency.** Routes that create something accept an `Idempotency-Key` header (`src/idempotency.js`): the same key
with the same body answers the first answer again and creates nothing; with a different body it is a 409
`idempotency_mismatch`.

**Lists** take `?limit=` (1 to 100, default 10) and `?starting_after=<id>` (the last id of the previous page) and
answer `{ "data": [...], "has_more" }`, newest first.

## Accounts

`GET /accounts` lists the customer's accounts with their `role`; `GET /accounts/:accountId` shows one.

## Payments

A one-off transfer:
`{ id, accountId, amount, currency, creditorName, creditorIban, reference, executionDate, status, failureReason, transferId, createdBy, createdAt }`.

| route | who | what |
| --- | --- | --- |
| `POST /accounts/:accountId/payments` | owner | body `{ amount, currency, creditorName, creditorIban, reference?, executionDate? }` → 201 |
| `GET /accounts/:accountId/payments` | holders | the account's payments, as a list |
| `GET /accounts/:accountId/payments/:id` | holders | 200 the payment |
| `POST /accounts/:accountId/payments/:id/cancel` | owner | scheduled → cancelled; 409 otherwise |

Fields, in this order: `amount`; `currency`; `creditorName` (1 to 70 characters); `creditorIban` (not the account's
own); `reference` (at most 140 characters, `""` by default); `executionDate` (today by default, up to 90 days ahead).
The account must be open (409).

A payment for today is submitted at once: 201 with `status: "executed"` and the `transferId`, or 422 when the daily
limit would be exceeded, or 502 when the gateway refused (the payment is then `failed`). A later payment is
`scheduled` and executed by `runDue()` on its execution date: `executed`, or `failed` with `failureReason`
`daily_limit`, `bank_rejected` or `account_closed`. `endToEndId` is the payment id.

## `GET /health`

No token. 200 `{ "ok": true }`.
