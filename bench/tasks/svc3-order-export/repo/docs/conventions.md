# shopdesk back office: conventions

## Running the service

`createApp(deps)` in `src/app.js` returns an `http.Server`; the caller decides when to listen.

| dependency | what it is |
| --- | --- |
| `store` | `createStore()` from `src/store.js`: the database client (asynchronous; `get`, `getMany`, `list`, `insert`, `update`). Records are described in `docs/data.md`. |
| `staff` | `createStaff()` from `src/staff.js`: `lookup(token)` gives `{ userId, shopId, role }` or `null`. |
| `clock` | `clock.now()`: milliseconds since the epoch. |
| `audit` | `audit.record(event)`: the audit trail (may return a promise). |
| `logger` | `logger.info/warn/error(message, fields)`. |

The store is a network database in production: every call is a round trip.

## Shops and staff

Many shops run on one deployment. Every staff member works for exactly one shop (`shopId` of their session) and sees
only that shop's data. A record of another shop does not exist for them (**404**). No endpoint takes a shop id from
the request.

Requests carry `Authorization: Bearer <session token>`; without a valid one every endpoint except `GET /health`
answers **401**. Roles, lowest first: `packer`, `support`, `manager`, `owner`; each may do what the roles below may.

| role | may |
| --- | --- |
| `packer` | read orders to pack and ship them (items, shipping address, note). Never customer records or contact details. |
| `support` | also read customers and export them, with contact details masked |
| `manager`, `owner` | everything, with contact details in full |

A role that is too low gets **403**.

## Personal data

A customer's e-mail address and phone number are shown in full only to `manager` and `owner`. `support` sees them
masked (`j***@example.com`, `***4567`; `lib/privacy.js` `contactFor`). `packer` never sees them, nor anything else
from the customer record. This holds for every response: JSON, exports, everything.

## Responses and errors

JSON responses carry `cache-control: no-store`. Errors are `{ "error": "<code>" }`; a 400 also names each invalid
parameter:

```json
{ "error": "validation_failed", "fields": { "since": "must be a date YYYY-MM-DD" } }
```

Codes: 400 `validation_failed`, 401 `unauthenticated`, 403 `forbidden`, 404 `not_found`, 500 `internal`.

Lists take `?limit=` (1 to 200, default 50) and `?offset=` and answer `{ data, limit, offset, total }`.

## Money and time

- Amounts are stored as integers of minor units (`totalCents`) in the shop's currency (`shop.currency`) and shown as
  decimal strings with the currency's digits (`lib/money.js` `formatMinor`: `"12.30"` EUR, `"1200"` JPY).
- Instants are stored as ISO 8601 UTC. Everything a person reads, and every date a person types in a filter, is in
  the shop's time zone (`shop.timeZone`, `lib/dates.js`): dates as `YYYY-MM-DD`, times as `YYYY-MM-DD HH:mm`.

## Audit

Reading data out of the system in bulk is audited: every export calls `audit.record()` once with
`{ at, shopId, actorId, action: 'export.<what>', rows }` (`rows`: how many data rows went out).
