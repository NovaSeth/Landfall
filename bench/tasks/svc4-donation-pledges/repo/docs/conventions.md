# Conventions

How every part of the giving service behaves. New parts follow the same rules unless their page says otherwise.

## People and access

- Donors sign up with the identity provider and sign in with `Authorization: Bearer <token>`. Staff of the
  fundraising team have the role `fundraiser`; everybody else is a `donor`.
- Public routes (campaign pages) need no token. Every other route answers 401 without a valid one.
- A donor sees only their own gifts. Fundraisers see everything. A record the caller may not see is answered with 404,
  exactly like one that does not exist. A route that is for fundraisers only answers 403 to donors.

## Errors: problem details

Every error is an RFC 9457 problem document, `content-type: application/problem+json`:

```json
{ "type": "https://problems.giving.example/validation", "title": "Invalid request", "status": 422,
  "detail": "some values are invalid", "instance": "/campaigns/spring-2026/donations",
  "errors": [{ "pointer": "/amount/value", "detail": "must be a decimal string with 2 decimals" }] }
```

| status | type (after `https://problems.giving.example/`) | when |
| --- | --- | --- |
| 400 | `bad-request` | The body is missing, over 16 KiB, not JSON or not a JSON object. |
| 401 | `unauthenticated` | No valid token on a route that needs one. |
| 402 | `payment-declined` | The payment provider declined the card or the debit. |
| 403 | `forbidden` | The caller's role does not allow the route. |
| 404 | `not-found` | No such route or record, or one the caller may not see. |
| 409 | `campaign-closed` | A gift to a campaign that is closed. |
| 409 | `conflict` | The record's state does not allow the action. |
| 422 | `validation` | Invalid values. `errors` lists every problem: `pointer` (RFC 6901, into the body) or `parameter` (query string), and a `detail`. |
| 502 | `payment-unavailable` | The payment provider could not be reached. |
| 500 | `internal` | Anything unexpected. Never contains internal details; those go to the log. |

## Values

- Body fields the route does not document are ignored.
- Booleans are JSON `true` / `false` only. Whole numbers are JSON numbers without a fraction (not `"5"`, not `4.5`).
  Free text is trimmed; an empty text is `null`.
- Timestamps are ISO 8601 UTC with milliseconds, from `deps.clock`.

## Money

- An amount is `{ "value": "25.00", "currency": "EUR" }`. `value` is a string with exactly as many decimals as the
  currency has minor units (EUR, GBP, CHF: 2; JPY: 0) and no sign, exponent or spaces. `src/money.js` parses and
  formats it.
- Inside the service amounts are whole numbers of minor units (`amount_minor`), never floating point. Sums are sums of
  minor units.
- A gift is in the campaign's currency, from 1 to 10 000 whole units of it (1.00 to 10000.00 EUR, 1 to 10000 JPY).
  Anything else is a validation error on `/amount/value` or `/amount/currency`.

## Lists

`page` (from 1, default 1) and `per_page` (1 to 50, default 20). The answer is
`{ "items": [...], "page": 1, "per_page": 20, "total": 57 }`, newest first. Invalid values are 422 with the
`parameter` named.

## Logging

`deps.logger` gets one line per gift and per failure, with ids, amounts and codes: who, what, which record.
