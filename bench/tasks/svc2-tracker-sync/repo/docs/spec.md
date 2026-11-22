# issue-mirror: specification

The issues of our web app live in the vendor's tracker, but the team plans its work in our own tools. issue-mirror
keeps a copy of one tracker project's issues: an administrator (or the nightly job, which has an admin key) starts a
sync, the service downloads the issues that changed since the previous sync from the tracker's REST API, and anyone
on the team can search the copy and see which labels are in use.

## Running the service

`createServer(deps)` in `src/server.js` returns an `http.Server`; the caller decides when to listen. All state and
all outside effects go through `deps`:

| dependency | what it is |
| --- | --- |
| `store` | The issue store, `createStore()` from `src/store.js` (see below). All issues and the sync state live there. |
| `apiKeys` | `createApiKeys()` from `src/api-keys.js`. `apiKeys.lookup(key)` returns `{ user, admin }` for a known key (`admin` is `true` for administrators) or `null`. |
| `remote` | `{ baseUrl, token, project }`: the tracker API's base URL without a trailing slash (`https://tracker.example/api/v3`), the API token of our integration account, and the project key (`web-app`). |
| `httpGet` | `httpGet(url, options)` performs one HTTP GET (see below). The only way the service talks to the tracker. |
| `sleep` | `sleep(ms)` resolves after `ms` milliseconds. Every wait of the service goes through it. |
| `clock` | `clock.now()` returns the current time in milliseconds since the epoch. Every timestamp comes from it. |
| `logger` | `logger.info(message, fields)`, `logger.warn(...)`, `logger.error(...)`. Optional; silent by default. |

### `store`

Behaves like the database client used in production: every method is asynchronous and returns copies.

- `get(id)` resolves to the issue record with this id, or `null`.
- `put(issue)` stores the record under `issue.id`, replacing any record with the same id.
- `list()` resolves to an array of all issue records, in no particular order.
- `getMeta(name)` resolves to the value stored under `name`, or `null`; `setMeta(name, value)` stores a JSON value.

### `httpGet(url, options)`

Resolves to `{ status, headers, body }`: the status code, the response headers (an object with lower-case names)
and the body as a `Buffer`. It rejects on network errors. It does not follow redirects: a 3xx answer comes back as it
is, with its `location` header. `options` (all optional):

- `headers`: an object of request header names and values.
- `timeoutMs`: reject when the complete response has not arrived within this many milliseconds. Without it, httpGet
  waits for as long as the connection stays open.
- `maxBytes`: stop reading the body after this many bytes; `body` then holds only those bytes.

`src/http-get.js` is the implementation used in production.

## Conventions

- Responses are JSON (`content-type: application/json`). Errors are `{ "error": "<message>" }`.
- Authentication: `Authorization: Bearer <api key>`. Every route except `GET /health` answers 401 when the header is
  missing or the key is unknown. Routes marked *admin* answer 403 to a known key that is not an administrator's.
- Times in responses are ISO 8601 strings in UTC.

## The tracker API

`GET {baseUrl}/projects/{project}/issues` lists the issues of a project. Query parameters: `per_page` (at most 100),
`sort=updated` and `direction=desc` (most recently updated first), and `since` (an ISO 8601 time: only issues
updated at or after it). Every request carries `Authorization: Bearer <token>` and `Accept: application/json`.

A successful answer is 200 with a JSON array of issues:

| field | |
| --- | --- |
| `id` | positive integer, unique in the tracker, never changes |
| `number` | positive integer, the issue's number in the project |
| `title` | string of at most 512 characters |
| `state` | `"open"` or `"closed"` |
| `labels` | array of label names (strings) |
| `author` | the author's user name (string) |
| `updated_at` | when the issue last changed, ISO 8601 in UTC, for example `2026-10-30T14:05:00Z` |
| `body` | the description, a string of at most 65536 characters |

**Pagination.** When there are more issues, the answer has a `Link` header (RFC 8288) with a link of relation type
`next`; its target is the next page. The last page has no `next` link.

**Redirects.** When a project has been renamed, the tracker answers 301, 302, 307 or 308 with a `Location` header.
The service then requests that address, resolved against the address it requested.

**Rate limits.** When the integration has made too many requests, the tracker answers 429, or 403 with the header
`x-ratelimit-remaining: 0`. The `Retry-After` header says how long to wait before trying again, and
`x-ratelimit-reset` says when the limit resets, in Unix seconds.

## Sync

### `POST /sync` (admin)

No body. Runs one sync and answers when it has finished. Only one sync runs at a time: while one is running, another
`POST /sync` answers 409.

1. The first request is `GET {baseUrl}/projects/{project}/issues?per_page=100&sort=updated&direction=desc`, with
   `&since=<cursor>` added when there is a cursor (see below).
2. Every issue of a page is upserted by `id`: a new id creates a record, a known id replaces it. A stored record has
   exactly the eight fields above.
3. While a page has a `next` link, the service requests the link's target.
4. The cursor is the greatest `updated_at` the service has seen. The next sync passes it as `since`, so that it only
   downloads what changed.

A successful sync answers 200 `{ "pages", "fetched", "created", "updated" }`: the pages it received, the issues on
them, how many issues were new, and how many replaced a stored record.

**Waiting and retrying.** Every retry requests the same address again.

- On a rate limit answer the service waits as long as `Retry-After` says, or else until `x-ratelimit-reset`, or else
  60 seconds, and retries. It waits at most 5 times in one sync; a sixth rate limit answer fails the sync.
- On a 5xx answer, or when `httpGet` rejects, the service retries after 1 s, then 2 s, then 4 s. When the fourth
  attempt fails too, the sync fails.
- Any other answer that is not a 200 with a JSON array, or a redirect without a `Location`, fails the sync at once.

A failed sync answers 502 `{ "error", "pages" }`, where `pages` is the number of pages it had received.

### `GET /sync/status`

200 `{ "lastRunAt", "lastResult", "cursor" }`: when the latest sync finished (`null` before the first), `"ok"` or
`"failed"` for its outcome (`null` before the first), and the cursor (`null` while there is none).

## Issues

### `GET /issues`

Query parameters, all optional:

- `q`: only issues whose title or body contains this text, ignoring case.
- `state`: `open` or `closed`; any other value answers 400.
- `label`: only issues that carry exactly this label.
- `page`: a positive integer, 1 by default; anything else answers 400.

200 `{ "page", "total", "items" }`: `total` is the number of matching issues, and `items` holds at most 50 of them,
the stored records sorted by `updated_at`, most recent first (on equal times, the higher `id` first). Page 2 holds
the next 50, and so on; a page past the end has no items.

### `GET /labels`

200 `[{ "label", "count" }, ...]`: every label of the stored issues, with the number of issues that carry it, sorted
by count (highest first), then by label (ascending, comparing strings the way JavaScript's `<` does).

### `GET /health` (public)

200 `{ "ok": true }`.
