# short-links: specification

Short links for our newsletters and campaigns. A signed-in user turns a long address into a short one
(`https://sho.rt/spring-sale`); anyone who opens the short link is sent on to the long address. The owner of a
link can see how often it was followed, delete it, and ask for a preview: the service fetches the destination
page and remembers its title, so that the link's info page can tell people where a short link leads before they
follow it.

Links are unlisted: nobody can browse or search them, so the short URL is the only way to reach a link.

## Running the service

`createServer(deps)` in `src/server.js` returns an `http.Server`; the caller decides when to listen. All state
and all outside effects go through `deps`:

| dependency | what it is |
| --- | --- |
| `store` | The link store, `createStore()` from `src/store.js` (see below). All link data lives there. |
| `apiKeys` | `createApiKeys()` from `src/api-keys.js`. `apiKeys.userFor(key)` returns the user id (a string) that owns an API key, or `null`. |
| `clock` | `clock.now()` returns the current time in milliseconds since the epoch. Every timestamp comes from it. |
| `fetchPage` | `fetchPage(url, options)` downloads a web page (see below). Used only for previews. |
| `resolve` | `resolve(hostname)` looks a host name up in DNS (see below). |
| `logger` | `logger.info(message, fields)`, `logger.warn(...)`, `logger.error(...)`. Optional; silent by default. |
| `config` | `{ baseUrl }`: the public origin of short links, for example `https://sho.rt` (no trailing slash). |

### `store`

Behaves like the database client used in production: every method is asynchronous and returns copies, so a link
read from the store is a snapshot, not a live object.

- `insert(link)` adds a link and resolves to `true`, or to `false` when a link with the same `alias` exists
  (aliases are unique).
- `get(alias)` resolves to the link or `null`.
- `update(alias, changes)` sets the given fields and resolves to the updated link, or `null` when there is no such link.
- `increment(alias, field, by = 1)` adds `by` to a numeric field in one step and resolves to the new value, or `null`.
- `remove(alias)` resolves to `true` when a link was removed, `false` when there was none.

### `fetchPage(url, options)`

Resolves to `{ status, headers, body }`: the HTTP status code, the response headers (an object with lower-case
names, for example `headers.location`) and the body as a `Buffer`. It rejects on network errors (unknown host,
refused connection, reset). `url` is an absolute URL string. `options` (all optional):

- `maxBytes`: stop reading the body after this many bytes; `body` then holds only those bytes. Without it the
  whole body is read, however large it is.
- `timeoutMs`: reject when the response has not been received completely within this many milliseconds. Without
  it the fetcher waits for as long as the remote server keeps the connection open.
- `redirect`: `'follow'` (the default) follows redirects inside the fetcher and resolves to the final response;
  `'manual'` resolves to a 3xx response as it is, with its `Location` header.

The fetcher connects to one of the addresses that `resolve` returns for the URL's host name.

### `resolve(hostname)`

Resolves to an array of the IP addresses a host name has, as text (IPv4 dotted decimal such as `93.184.216.34`,
or IPv6 such as `2606:2800:220:1::248`). A host name that is itself an IP address resolves to that address. Rejects
when the name does not exist.

## Conventions

- Requests and responses are JSON (`content-type: application/json`), except the redirect and the info page.
- Errors are `{ "error": "<message>" }` with the status code given below.
- On a route that takes a body, a body that is missing, larger than 16 KiB or not valid JSON is answered with 400.
- Authentication: `Authorization: Bearer <api key>`. A route marked *signed in* answers 401 when the header is
  missing or the key is unknown. Routes marked *owner* are signed in, and only the user who created the link may
  use them; any other signed-in user gets 403. For an alias that has no link they answer 404.

## Links

A link has an `alias`, a `url`, an `owner` (the user id that created it), `hits` (how many times the short link was
followed), a `title` (from the latest successful preview, `null` before) and `createdAt` (ISO 8601, from the clock).

**Aliases.** An alias is 3 to 64 characters long and is made of the letters `A-Z` and `a-z` and the digits `0-9`. A
single `-` or `_` may separate groups of letters and digits (`spring-sale`, `q3_report`, `a-b_c`), but an alias never
starts or ends with `-` or `_` and never has two of them in a row. Aliases are case-sensitive. `health` and `links`
are reserved and cannot be used. When the user does not choose an alias, the service picks a new one of 7 letters
and digits.

**URL.** `url` is the address of the destination page: an absolute URL of at most 2048 characters. The service
keeps it in normalized form, the way the WHATWG URL parser serializes it (`HTTPS://Example.COM` becomes
`https://example.com/`), and returns that form everywhere.

## Routes

### `POST /links` (signed in)

Body `{ "url": "...", "alias": "..." }`; `alias` is optional.

- 201 `{ "alias", "url", "shortUrl" }` where `shortUrl` is `<baseUrl>/<alias>`.
- 400 when `url` is missing, not a string, not an absolute URL or longer than 2048 characters, or when `alias` is
  given but is not a valid alias (including the reserved ones).
- 409 when the alias is already in use.

### `GET /:alias` (public)

- 302 with `Location: <url>`, and the link's `hits` grows by one.
- 404 when there is no link with this alias.

### `GET /:alias/info` (public)

- 200 `content-type: text/html; charset=utf-8`: a small page for people who want to check a short link before
  following it. It shows the link's title (or that there is no preview yet) and the destination address, as text
  and as a link to it. Opening the info page does not count as a hit.
- 404 when there is no link with this alias.

### `GET /links/:alias/stats` (owner)

- 200 `{ "alias", "url", "hits", "title", "createdAt" }`.

### `DELETE /links/:alias` (owner)

- 204 without a body. The short link stops working at once (404) and the alias becomes free again.

### `POST /links/:alias/preview` (owner)

No body. The service fetches the link's `url` with `fetchPage`. When the answer is a redirect (status 301, 302, 303,
307 or 308 with a `Location` header), the service continues with the address in `Location`, resolved against the
address it came from. The page it ends on must answer 200; its body is read as UTF-8 and the title is the text
inside the first `<title>...</title>` element, with leading and trailing whitespace removed, every run of whitespace
replaced by a single space, and cut to 200 characters. A page without a title, or with an empty one, gives `null`.

- 200 `{ "alias", "title" }`, and the link's `title` is replaced.
- 502 when the page could not be fetched: the fetcher rejected, the final status is not 200, or the redirects do not
  end. The stored title stays as it was.

### `GET /health` (public)

- 200 `{ "ok": true }`.
