# team-wiki: specification

The team wiki: pages anyone in the office network can read and search, and that signed-in colleagues can edit. Pages
are server-rendered HTML. Every page has a "Sign in" link (or, when signed in, a "Sign out" button) and a language
switch, and all three bring the user back to the page they were on.

## Running the service

`createServer(deps)` in `src/server.js` returns an `http.Server`; the caller decides when to listen. All state and
all outside effects go through `deps`:

| dependency | what it is |
| --- | --- |
| `store` | `createStore()` from `src/store.js`: pages and sessions. Asynchronous, returns copies. |
| `users` | `createUsers()` from `src/users.js`: `users.add(username, password)` creates an account, `await users.verify(username, password)` resolves to the username or `null`. |
| `clock` | `clock.now()` returns the current time in milliseconds since the epoch. |
| `logger` | `logger.info(message, fields)`, `logger.warn(...)`, `logger.error(...)`. Optional; silent by default. |
| `config` | `{ baseUrl }`: the public origin of the wiki, for example `https://wiki.example.com` (no trailing slash). |

## Conventions

- Pages are `text/html; charset=utf-8`. Forms are posted as `application/x-www-form-urlencoded`; a form body larger
  than 16 KiB is answered with 413.
- Redirects are `303 See Other` with a `Location` header and no meaningful body.
- The session is the cookie `sid` (`HttpOnly; SameSite=Lax; Path=/`). The language is the cookie `lang`, one of
  `en`, `de` and `pl` (default `en`); it changes the labels of the page chrome, not the pages.
- Page names are any text of 1 to 100 characters without `/` or control characters, for example `Onboarding`,
  `VPN setup` or `Zürich office`. A page's address is `/pages/<name>` with the name percent-encoded as a URL path
  segment (`/pages/VPN%20setup`, `/pages/Z%C3%BCrich%20office`).

## Return addresses

Signing in, signing out and switching the language send the user back to where they were. That place is the `next`
parameter: an address on the wiki, given as a path with its query string, for example `/pages/VPN%20setup` or
`/search?q=vpn&tag=it`. Like a link a browser follows, `next` may also be written with plain letters and spaces
instead of percent-encoding (`/pages/Zürich office`, from a link pasted into chat); that is the same address as
`/pages/Z%C3%BCrich%20office`. When `next` is missing, empty or not an address on the wiki, the user goes to `/`
instead.

The "Sign in" link of a page is `/login?next=<the page's path and query, percent-encoded as a query value>`. Pages
that need a signed-in user redirect a visitor to the same `/login?next=...` address.

## Routes

### `GET /`

The start page: a welcome text and links to the most recently changed pages.

### `GET /pages/:name`

The page (title and text), or 404 with a "no such page" page. Signed-in users also see an "Edit" link to
`/pages/:name/edit`.

### `GET /pages/:name/edit` (signed in)

A form that posts the page text (`text`, at most 10 000 characters) to `POST /pages/:name`. Works for pages that do
not exist yet, which is how pages are created.

### `POST /pages/:name` (signed in)

Saves the page and redirects to `/pages/:name`. 400 when `text` is missing or too long, or the name is not valid.

Signed-in routes redirect a visitor who is not signed in to `/login?next=<the path and query of the request>`; for
`POST /pages/:name` that is the edit form of the page.

### `GET /search?q=<text>&tag=<tag>`

The pages whose name or text contains `q` (case-insensitive), with links to them. `tag` is optional and narrows the
search to pages whose text contains `#<tag>`.

### `GET /login?next=<address>`

The sign-in form: `username`, `password` and a hidden `next` field that carries the `next` of the request, so that
the address survives the round trip. The form posts to `POST /login`.

### `POST /login`

Form `username`, `password`, `next`.

- Correct: a new session (cookie `sid`) and a redirect to the return address.
- Wrong: 401, the sign-in form again with "Wrong username or password." and the same `next`.

### `POST /logout`

Form `next`. Ends the session (the `sid` cookie is cleared) and redirects to the return address.

### `POST /language`

Form `lang`, `next`. Sets the `lang` cookie (`Path=/`, one year) when `lang` is one of `en`, `de`, `pl`, and
redirects to the return address. Any other `lang` leaves the cookie as it was.

### `GET /health`

`200 application/json` `{ "ok": true }`.
