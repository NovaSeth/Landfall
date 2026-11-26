# lanes: specification

The member portal of our swimming club. Anyone can see the week's timetable and the page of each class; members
sign in with their portal token, book and cancel classes (one credit each), see their dashboard and choose the
language the portal speaks to them in. The portal speaks English, Polish and German.

## Running the service

`createServer(deps)` in `src/server.js` returns an `http.Server`; the caller decides when to listen.

| dependency | what it is |
| --- | --- |
| `store` | `createStore()` from `src/store.js`: classes, members' profiles and bookings. Asynchronous, returns copies. |
| `tokens` | `createTokens()` from `src/tokens.js`. `tokens.memberFor(token)` returns the member id a portal token belongs to, or `null` (unknown, revoked, or the member is suspended). `tokens.revoke(token)`. |
| `cache` | `createCache({ clock })` from `src/cache.js`: the service's in-process response cache (`get`, `set`, `delete`, `keys`, `size`, `clear`, `values`). Everything the service caches goes into it. |
| `clock` | `clock.now()`: the current time in milliseconds since the epoch. |
| `logger` | `logger.info/warn/error(message, fields)`. Optional; silent by default. |

The timetable and the class pages are read far more often than anything changes, and a class's free spots come
from the pool's booking system, which is slow; that is what the cache is for. In production a CDN sits in front of
the portal and honours the `Cache-Control` and `Vary` response headers.

### Store

- Classes: `{ id, startsAt, capacity, names: { en, pl, de }, descriptions: { en, pl, de } }`. `listClasses()`,
  `getClass(id)`.
- Members: `{ id, name, lang, balance }` (`lang` is `null` until the member picks one; `balance` is credits).
  `getMember(id)`, `setMemberLanguage(id, lang)`, `addToBalance(id, amount)` (atomic, resolves to the new balance).
- Bookings: `book(classId, memberId)` resolves to `false` when the class is full or the member already has a
  booking for it, otherwise `true` (atomic); `cancel(classId, memberId)` resolves to `true` when there was a
  booking; `bookingsOf(memberId)`; `countBookings(classId)`.

## Conventions

- Requests and responses are JSON. Errors are `{ "error": "<message>" }` with the status given below.
- A route that takes a body answers 400 when the body is missing, larger than 16 KiB or not valid JSON.
- Signed in means `Authorization: Bearer <portal token>` with a token that `tokens.memberFor` accepts. *Members*
  routes answer 401 otherwise. On *public* routes a token is optional; an invalid one answers 401.

## Language

Every response that has text in it says which language it is in (`lang`: `en`, `pl` or `de`). The language of a
response is, in this order:

1. the `lang` query parameter, when given (any other value than `en`, `pl` or `de` is answered with 400);
2. the signed-in member's own choice (`PUT /me/language`), when they made one;
3. the `Accept-Language` request header: the language ranges in descending order of their `q` value (ranges with
   equal `q` keep their order, `q=0` ranges are ignored), and the first one whose primary subtag is `en`, `pl` or
   `de` (case-insensitive) decides; `*` means English;
4. English.

## Freshness

The timetable and class pages may be up to 60 seconds old (in particular `spotsLeft`). A member's own bookings,
cancellations and language choice show at once in everything that member sees afterwards.

## Routes

### `GET /timetable` (public)

200 `{ "lang", "classes": [ { "id", "name", "startsAt", "spotsLeft" } ] }`, every class from now on, by
`startsAt`. `name` is in the response's language; `spotsLeft` is the capacity minus the bookings.

### `GET /classes/:id` (public)

200 `{ "lang", "id", "name", "description", "startsAt", "spotsLeft" }`, and for a signed-in member also
`"booked": true | false` (whether this member has booked the class). 404 for an unknown class.

### `GET /dashboard` (members)

200 `{ "lang", "member": { "id", "name" }, "balance", "bookings": [ { "classId", "name", "startsAt" } ] }`: the
member's own data, bookings by `startsAt`, names in the response's language.

### `POST /classes/:id/bookings` (members)

No body. Books the class for the member and takes one credit: 201 `{ "classId", "balance" }`. 404 for an unknown
class; 402 when the balance is 0; 409 when the class is full or already booked by this member.

### `DELETE /classes/:id/bookings` (members)

Cancels the member's booking and gives the credit back: 204. 404 when the member has no booking for the class.

### `PUT /me/language` (members)

Body `{ "lang": "en" | "pl" | "de" }`. 200 `{ "lang" }`; 400 for anything else.

### `POST /sign-out` (members)

Revokes the token: 204. The token is unknown from then on.

### `GET /health`

200 `{ "ok": true }`.
