# hall-site: specification

The website of the Upper Brook Village Hall Association. Anyone can read the public pages and the events; members
who are signed in can read the members' phone directory and the minutes of committee meetings; committee members
(admins) can list the members with their contact details and create and delete events through a small JSON API that
the committee's spreadsheet tool calls.

## Running the service

`createServer(deps)` in `src/server.js` returns an `http.Server`; the caller decides when to listen.

| dependency | what it is |
| --- | --- |
| `store` | `createStore(seed)` from `src/store.js`: events, members and minutes. Asynchronous, returns copies. |
| `sessions` | `createSessions()` from `src/sessions.js`. `sessions.lookup(token)` returns `{ userId, role }` (`role` is `'member'` or `'admin'`) or `null`. |
| `logger` | `logger.info(message, fields)`, `logger.warn(...)`, `logger.error(...)`. Optional; silent by default. |
| `config` | `{ siteName }`, shown in page titles. Optional. |

## Addresses

Addresses are not case-sensitive, and a trailing slash makes no difference: `/Events/Summer-Fair/`,
`/EVENTS/summer-fair` and `/events/summer-fair` are the same page. Only the path counts; a query string
(`?ref=newsletter`) is ignored. The canonical address of a page is the lower-case path without a trailing slash.
For a `GET` or `HEAD` to a non-canonical address the service may either answer as for the canonical address or
redirect (301 or 308) to the canonical address on this site, keeping the query string. For other methods it answers
as for the canonical address.

An address that leads to no page answers 404. Any method a route does not list answers 404 as well.

## Signing in

Sessions are created by the association's sign-in service, which shares `sessions` with this one. A request is signed
in when it carries the cookie `sid=<token>` and `sessions.lookup(token)` returns a session. A user whose `role` is
`admin` is also a member.

- *member* routes answer 401 when the request is not signed in.
- *admin* routes answer 401 when the request is not signed in and 403 when it is signed in with the role `member`.

## Pages (HTML)

Pages answer `content-type: text/html; charset=utf-8`. Every text taken from the store is HTML-escaped.

| route | access | answer |
| --- | --- | --- |
| `GET /` | public | The home page: the association's name and a link to every event (`/events/<slug>`). |
| `GET /about` | public | A short page about the association. |
| `GET /events` | public | Every event, ordered by date: title, date and a link to `/events/<slug>`. |
| `GET /events/:slug` | public | The event's title, date and description. 404 when there is no such event. |
| `GET /members/directory` | member | A table of every member: name and phone number. |
| `GET /members/minutes` | member | A list of the minutes, each linked to `/members/minutes/<slug>`. |
| `GET /members/minutes/:slug` | member | The title and text of one set of minutes. 404 when there is none. |

## Committee API (JSON)

Requests and responses are JSON (`content-type: application/json`). Errors are `{ "error": "<message>" }`.

### `GET /admin/members` (admin)

200 with an array of `{ "name", "email", "phone", "role" }`, ordered by name.

### `POST /admin/events` (admin)

Body `{ "slug", "title", "date", "description" }`.

- `slug`: 1 to 60 characters, lower-case letters and digits in groups separated by single hyphens (`summer-fair`).
- `title`: a string of 1 to 120 characters. `date`: `YYYY-MM-DD`, a real calendar date.
  `description`: a string of at most 4000 characters, optional (empty when missing).
- 201 with the event `{ "slug", "title", "date", "description" }`.
- 400 when the body is missing, larger than 16 KiB or not valid JSON, or a field is not as described.
- 409 when an event with this slug exists.
- 415 when the request's `content-type` is not `application/json`.

### `DELETE /admin/events/:slug` (admin)

204 without a body, or 404 when there is no such event. The event's page answers 404 from then on.

## Other

`GET /health` (public) answers 200 `{ "ok": true }`.
