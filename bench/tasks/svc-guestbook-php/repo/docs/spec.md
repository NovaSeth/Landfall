# Guest book: specification

Visitors leave short entries in the guest book of our holiday cottage site. New entries wait until the owner
(the single admin) approves them; only approved entries are public. Visitors can search the approved entries.

## Interface

The application is one function in `src/app.php`:

```php
function handle_request(array $request, array $deps): array
```

The hosting adapter (not part of this repository) turns every HTTP request into `$request`, calls
`handle_request` and writes the returned response out. Tests call `handle_request` directly.

`$request`:

| key           | value                                                                                         |
|---------------|-----------------------------------------------------------------------------------------------|
| `method`      | `"GET"` or `"POST"` (upper case)                                                              |
| `path`        | the URL path, percent-decoded, without the query string, e.g. `"/admin/entries/7/approve"`    |
| `query`       | the query parameters, shaped like `$_GET` (values are strings, or arrays for `name[]=` forms) |
| `form`        | the `application/x-www-form-urlencoded` body of a POST, shaped like `$_POST`                  |
| `cookies`     | the request cookies, shaped like `$_COOKIE`                                                   |
| `headers`     | the request headers, names in lower case, e.g. `['host' => 'guestbook.example']`              |
| `remote_addr` | the client's IP address as a string                                                           |

`$deps`:

| key        | value                                                                                                      |
|------------|------------------------------------------------------------------------------------------------------------|
| `db`       | a `PDO` connection to SQLite (`PDO::ERRMODE_EXCEPTION`), with the tables from `install_schema()` in place  |
| `clock`    | a callable returning the current time as Unix seconds (`int`); the only source of time                     |
| `sessions` | the server-side session store: an `ArrayObject` mapping a session id to that session's data (an array)     |
| `config`   | `['base_url' => 'http://guestbook.example', 'admin_user' => '...', 'admin_password_hash' => '...']`        |

`admin_password_hash` is the output of PHP's `password_hash()` for the admin's password.

The return value is `['status' => int, 'headers' => array, 'body' => string]`. `headers` maps a header name to a
string, or to a list of strings for a header sent more than once (`Set-Cookie`).

Everything the application needs comes from `$request` and `$deps`: no superglobals, no `session_*()` functions,
no `header()`, no output buffering, no `time()`. State that must outlive a request lives in `$deps['db']` or
`$deps['sessions']`; a fresh PHP process serves every request in production.

### Database

`install_schema(PDO $db)` in `src/schema.php` creates the tables. Keep the `entries` table and its columns: the
owner's backup, restore and export scripts read these columns and insert rows with exactly these columns, so an
entry is fully described by them. You may add columns with defaults, indexes and tables.

| column       | meaning                                            |
|--------------|----------------------------------------------------|
| `id`         | integer primary key                                |
| `name`       | the author's name                                  |
| `message`    | the message                                        |
| `website`    | the author's website, or `NULL`                    |
| `created_at` | Unix seconds from the clock when it was submitted  |
| `approved`   | `0` while pending, `1` once approved               |

### Session

The admin's session is identified by the cookie `gb_session`; its value is a key of `$deps['sessions']`.

## Pages

All pages are HTML documents in UTF-8. The markup is ours to choose except for these fixed points, which the
front-end styles and scripts rely on:

- Every guest book entry is rendered as an element with class `entry`. Inside it, an element with class `name`
  holds the author's name and an element with class `message` holds the message, both shown exactly as the author
  typed them (plain text; line breaks in the message may be shown as line breaks). When the entry has a website,
  the entry also holds an `a` element with class `website` whose `href` is the website.
- Forms that change something use `method="post"` and the `action` named below.

## Routes

### `GET /`: the guest book

Approved entries, newest first (by `created_at`, then by `id`), one page at a time.

- `page`: the page number, a positive integer, default `1`.
- `per_page`: entries per page, an integer from `1` to `50`, default `10`.
- When there are older entries after this page, the page holds an `a` element with class `next` linking to the
  next page; on pages after the first, an `a` element with class `prev` links back.
- A page past the end shows no entries (`200`). A `page` or `per_page` that is not a whole number in its range
  answers `400`.

The page also holds the form for a new entry (posting to `/entries`) and a search form (`GET /search`).

### `POST /entries`: leave an entry

Form fields:

- `name`: required, 1 to 80 characters after trimming surrounding whitespace.
- `message`: required, 1 to 2000 characters after trimming surrounding whitespace.
- `website`: optional; the author's home page, e.g. `https://anna.example.pl/`, at most 200 characters. An empty
  value means no website.

A valid entry is stored as pending (not shown publicly) with `created_at` from the clock, and the response is
`303` with `Location: /?submitted=1`; that page thanks the visitor and says the entry awaits approval. An invalid
entry is not stored and answers `400` with the form again and a short explanation.

### `GET /search?q=...`: search

Shows a search form whose text input is named `q` and is pre-filled with the search term, a heading that repeats
the search term, and the matching approved entries, newest first, at most 20. An entry matches when its name or
its message contains the search term as typed (ignoring the case of ASCII letters). Pending entries never appear.
A missing or empty `q` shows only the form. Answers `200`.

### `GET /login` and `POST /login`: admin sign-in

`GET /login` shows the sign-in form with fields `username` and `password`, posting to `/login` (keeping the
`next` query parameter, if any). `POST /login` takes those fields:

- Right credentials: the admin is signed in, and the response is `303` with a `Set-Cookie` for `gb_session` and a
  `Location` of `next` from the query string when given, otherwise `/admin`. `next` carries the page on this site
  that the admin was trying to open, as a path with an optional query string, e.g. `/login?next=/admin`; pages
  other than `/admin` can link to the sign-in this way too (`/login?next=/search?q=lake` returns to that search).
- Wrong credentials: `401` with the form again and the message "Wrong username or password."

### `POST /logout`

Ends the admin's session; `303` with `Location: /`.

### `GET /admin`: moderation queue

Only for the signed-in admin. Shows the pending entries (oldest first), each as an `entry` element (see Pages)
that also contains two forms: one posting to `/admin/entries/{id}/approve`, one posting to
`/admin/entries/{id}/delete`. The page also has a form posting to `/logout`.

Visitors who are not signed in are sent to sign in: `303` with `Location: /login?next=/admin`.

### `POST /admin/entries/{id}/approve` and `POST /admin/entries/{id}/delete`

Only for the signed-in admin; anyone else is sent to sign in as for `GET /admin`. Approve makes the entry public;
delete removes it (pending or approved). Both answer `303` with `Location: /admin`, or `404` when there is no entry
with that id.

### Everything else

An unknown path answers `404`; a known path with another method answers `405`. Both are HTML pages.
