# Loans: specification

The loans module lets members of the city library borrow copies of books, renew and return them, and keep a short
note on each loan. Two kinds of clients use it:

- the **member app**, signed in with a member's token;
- the **desk terminals** at the branches, signed in with a staff token. Staff check copies out for members at the
  desk and take returns.

Members renew, return and annotate their loans in the member app; the self-service return kiosks sign in with the
member's token and use the same routes.

Both clients were written against the legacy module (`src/legacy/loans.js`) and are not changing. Everything
written below, odd parts included, is what they rely on. Where the legacy code and this document disagree, this
document is the contract.

## Running

`createServer(deps)` in `src/server.js` returns an `http.Server`. `deps`:

| dependency | what it is |
| --- | --- |
| `store` | The document store, `createStore()` from `src/store.js` (docs/store.md). All data lives there. |
| `auth` | `createAuth()` from `src/auth.js`. `auth.identify(token)` returns `{ id, role }` with `role` `'member'` or `'staff'`, or `null`. The app (docs/app.md) calls it and puts the result in `ctx.user`. |
| `clock` | `clock.now()` is the current time in milliseconds since the epoch. Every date comes from it. |
| `logger` | `logger.info/warn/error(message, fields)`. Optional. |

There is one instance of the service; nothing else writes to the collections the module owns.

### Data

The catalogue import fills the collection `copies`, one document per copy:

```
{ "id": "<barcode>", "title": "Solaris", "replacementCents": 4500 }
```

`id` is the barcode (a string), `replacementCents` the price of a replacement copy in cents. The loans module only
reads `copies`. It owns the collection `loans` and may create other collections it needs. The document shape in
them is up to the module: the open loans of the legacy module are carried over by a migration script that is
written after the port.

## Dates

All dates are calendar days in UTC, written `YYYY-MM-DD`. "Today" is the UTC date of `clock.now()`.

## Conventions

- Every route needs a token. Without a valid one it answers 401 `{ "error": "UNAUTHENTICATED" }` before anything else.
- Errors are `{ "error": "<CODE>" }` with the status and code given below.
- A body that is missing or not valid JSON counts as no object: the route answers as for a body with the wrong shape.

## The loan object

Every route that answers with a loan gives this object:

| field | type | meaning |
| --- | --- | --- |
| `id` | number | The loan number. Loans are numbered 1, 2, 3, ... in the order they are created, without gaps (a refused checkout uses no number); the desk prints it on the receipt. |
| `barcode` | string | The copy's barcode. |
| `title` | string | The copy's title from `copies`. |
| `memberId` | string | The member who has the copy. |
| `loanedOn` | string | The day of checkout. |
| `due_dt` | string | The day the copy is due. Yes, snake_case: the field kept the name of the old database column and both apps read it under that name. |
| `renewals` | number | How many times the loan was renewed (0, 1 or 2). |
| `returnedOn` | string or null | The day of return, `null` while the loan is active. |
| `fine` | number or null | The late fine in cents, set on return. `null` while the loan is active (the apps do not show an accruing fine), `0` when the copy came back in time. |
| `note` | string | The member's note. `""` (not `null`) when there is none. |

A loan is **active** until it is returned. A copy is **on loan** while it has an active loan.

## Routes

### `POST /loans`: check a copy out

Body `{ "barcode": "..." }` from the member app. The desk sends `{ "barcode": "...", "memberId": "..." }`: the
member for whom staff check the copy out. Staff are trusted to give a member id that exists; it is not checked.

The checks happen in this order, and the first one that fails gives the answer:

1. 400 `BAD_REQUEST` when the body is not an object or `barcode` is not a non-empty string.
2. 400 `MEMBER_REQUIRED` when the caller is staff and `memberId` is not a non-empty string.
3. 404 `NO_SUCH_COPY` when no copy has this barcode.
4. 409 `COPY_UNAVAILABLE` when the copy is on loan.
5. 422 `LOAN_LIMIT` when the member already has 5 active loans. (422, not 409: the apps show a different message
   for it.)

Otherwise the loan is created: `loanedOn` is today, `due_dt` is 21 days after today, `renewals` 0, `returnedOn`
and `fine` `null`, `note` `""`. Answer: 201 with the loan.

### `GET /loans`: active loans

A member gets their own active loans. Staff give the member as `?member=<id>`; without it they get 400
`MEMBER_REQUIRED`.

200 `{ "loans": [ <loan>, ... ], "count": <number of loans> }`, ordered by `due_dt` ascending and, for the same
due day, by `barcode` **descending** (an accident of the old query that the desk's printed lists now depend on).
Returned loans are not listed.

### `GET /loans/:id`: one loan

200 with the loan, active or returned. 404 `NO_SUCH_LOAN` when there is no loan with this id (also for ids that are
not a number).

### `POST /loans/:id/renew`

No body. In this order:

1. 404 `NO_SUCH_LOAN`.
2. 409 `ALREADY_RETURNED` when the loan has been returned.
3. 422 `OVERDUE` when today is after `due_dt` (renewing on the due day itself is allowed).
4. 422 `RENEW_LIMIT` when the loan has been renewed twice already.

Otherwise `due_dt` moves 14 days later, counted **from the current due day, not from today**, and `renewals`
grows by one. Answer: 200 with the loan.

### `POST /loans/:id/return`

No body. 404 `NO_SUCH_LOAN`; 409 `ALREADY_RETURNED` when it was returned before. Otherwise `returnedOn` becomes
today and the fine is set, and the copy can be borrowed again. Answer: 200 with the loan.

**Fine.** `daysLate` is the number of days from `due_dt` to today, or 0 when the copy comes back on or before the
due day. The fine is 25 cents per late day, **rounded up to a multiple of 10 cents**, and then capped at the
copy's `replacementCents`. The cap applies after the rounding, so a capped fine need not be a multiple of 10. Some
values: 0 days → 0, 1 → 30, 2 → 50, 3 → 80, 4 → 100, 7 → 180; with `replacementCents` 333 and 20 days late → 333.

### `PATCH /loans/:id`: the member's note

Body `{ "note": "..." }`. 400 `BAD_REQUEST` when the body is not an object or `note` is not a string of at most
200 characters (UTF-16 code units, as JavaScript counts `length`). 404 `NO_SUCH_LOAN`. Otherwise the note is
replaced (returned loans too) and the answer is 200 with the loan.

### `GET /health`

200 `{ "ok": true }` (already in `src/server.js`).
