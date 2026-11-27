# Beanstamp loyalty API

This is the contract the till software, the member app and the staff back office are built against. The behaviour
below, including the parts that look odd, is relied on by clients that we cannot update in step with the service.
Do not change it.

## Principals and authentication

Every route below needs `Authorization: Bearer <token>`. `auth.identify(token)` gives the principal:

- `{ kind: 'member', memberNo }`: a member, through the member app;
- `{ kind: 'till', tillId }`: a till in a shop;
- `{ kind: 'staff', staffId }`: someone in the back office.

A missing header, a header that is not `Bearer <token>`, or a token that `identify` does not know is answered with
401 `UNAUTHENTICATED`. Each route says which principals may use it. Any other principal gets 403 `FORBIDDEN`.

"That member" means a member principal whose `memberNo` is the one in the path. A member who asks about any other
member number gets 403, whether or not that number exists. Staff asking about a member number that does not exist
get 404 `NO_MEMBER`.

## Errors

Every error is a JSON object `{ "error": "<human readable message>", "code": "<CODE>" }`. The codes are
`BAD_REQUEST` (400), `UNAUTHENTICATED` (401), `LOW_BALANCE` (402), `FORBIDDEN` (403), `NO_MEMBER` (404),
`NOT_FOUND` (404, an unknown route), `TOO_LARGE` (413), `UNKNOWN_REWARD` (422) and `INTERNAL` (500, something went
wrong on our side). Clients act on `code` and the status. The message is for people.

A route that takes a body answers 400 `BAD_REQUEST` when the body is missing, is not valid JSON, or is not a JSON
object. The same applies when a field has the wrong type or is out of range. A request that is refused (any 4xx
answer) changes nothing: no field, balance or entry is written.

## Members and points

A member has a `memberNo` (for example `M000123`), a `displayName`, a `tier` (`green` or `gold`), a `pointsBalance`
(a whole number, never below zero), `marketingOptIn` (true or false) and `joinedAt` (ISO 8601).

**Earning.** A purchase earns points at the member's tier rate: 10 points per 1.00 spent for `green`, 15 points per
1.00 for `gold`. The result is the exact amount times the rate, and fractions of a point are dropped, never rounded
up. For example, 4.99 on green earns 49, 2.30 on gold earns 34 and 0.05 on green earns 0.

**History.** Every change to a balance is an entry `{ "id", "type", "points", "at", "ref" }`:

- `id`: a number, increasing in the order entries are recorded;
- `type`: `earn`, `redeem` or `adjust`;
- `points`: the signed change (positive for earn, negative for redeem, either for adjust);
- `at`: ISO 8601 time the entry was recorded;
- `ref`: the receipt for `earn`, the reward id for `redeem`, the reason for `adjust`.

An earn of 0 points is still recorded.

## Routes

### `GET /v1/members/:memberNo/balance`: that member, or staff

200 `{ "member_no": "M000123", "pointsBalance": 120, "tier": "gold" }`.

Yes, `member_no` is snake case and `pointsBalance` is camel case. The member app parses exactly these names.

### `GET /v1/members/:memberNo/history?limit=<n>`: that member, or staff

200 `{ "member_no": "M000123", "entries": [ ... ] }` with the member's entries, newest first. Entries recorded at
the same time are ordered by `id`, higher first.

`limit` caps how many entries are returned. The default is 20. A value above 50 is treated as 50, not refused.
Anything that is not a positive whole number (missing, empty, `0`, `-3`, `2.5`, `abc`) means the default 20. There
is no paging.

### `POST /v1/purchases`: tills

Body `{ "memberNo": "M000123", "receipt": "T17-000981", "amount": "12.30" }`:

- `memberNo`: a string;
- `receipt`: the till's receipt number, a string of 1 to 64 characters, unique across all tills;
- `amount`: the amount paid, as a decimal string with at most two decimals (`"12.30"`, `"7.5"`, `"3"`), at most
  `"10000.00"`. A JSON number instead of a string is a 400.

- 201 `{ "entryId": 17, "awarded": 184, "pointsBalance": 1240 }`: the purchase earned `awarded` points, recorded as
  an `earn` entry with `ref` = the receipt. `pointsBalance` is the member's balance after it.
- 200 `{ "entryId", "awarded", "pointsBalance", "duplicate": true }` when this receipt was already recorded:
  tills retry when a reply is lost, so a receipt counts once. The answer describes the original entry (its id and
  its points) and the current balance of the member it was recorded for. This holds whatever the rest of the body
  says, and nothing is recorded.
- 404 `NO_MEMBER` when there is no member with this number.

### `POST /v1/members/:memberNo/redemptions`: that member

Body `{ "reward": "latte" }`. The rewards and their costs are in `src/rewards.js`.

- 201 `{ "entryId", "spent", "pointsBalance" }`: the cost was taken from the balance and recorded as a `redeem`
  entry (`points` = minus the cost, `ref` = the reward id).
- 402 `LOW_BALANCE` when the balance is lower than the cost. Nothing changes. The till app shows its "top up your
  card" screen on exactly this status, which is why it is 402.
- 422 `UNKNOWN_REWARD` when the reward is not in the catalogue.

### `PATCH /v1/members/:memberNo`: that member

The member edits their profile. The body may contain `displayName` (a string of 1 to 40 characters) and
`marketingOptIn` (true or false). Both are optional, and a field that is not given keeps its value.

- 200 `{ "member_no", "displayName", "tier", "marketingOptIn", "joinedAt" }`: the profile after the change.

### `POST /v1/members/:memberNo/adjustments`: staff

Body `{ "points": -250, "reason": "duplicate card merged" }`: `points` is a whole number other than 0 between
-100000 and 100000, and `reason` is a string of 1 to 200 characters.

- 201 `{ "entryId", "pointsBalance" }`: recorded as an `adjust` entry (`ref` = the reason).
- 402 `LOW_BALANCE` when the adjustment would take the balance below zero. Nothing changes.

### `GET /health`: no authentication

200 `{ "ok": true }`.
