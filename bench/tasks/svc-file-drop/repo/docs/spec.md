# file-drop - specification

file-drop keeps each user's personal files and lets the owner share a single file through a link that works
without an account. Users only ever see and manage their own files and their own links.

## Conventions

- Callers identify themselves with the header `X-Api-Key: <key>`. `users.authenticate(key)` (see `src/users.js`)
  returns the user `{ id, name }` for a known key and `null` otherwise. Every route except `GET /health` and
  `GET /d/:token` needs a known key; without one the answer is `401`.
- Responses other than downloads are JSON. Errors are `{ "error": "<message>" }` with the status code given below.
- Times in responses are ISO 8601 strings in UTC (`2026-11-02T09:30:00.000Z`) taken from `clock.now()`.
- Metadata (files, links) lives in the injected `store`; the bytes of uploaded files live under `storageDir`.
- File ids and link tokens are chosen by the service. They are strings of letters, digits, `-` and `_`, so they can
  be put into a URL path as they are.

## Limits

- One file holds at most **5 MiB** (5 242 880 bytes).
- All files of one user together hold at most **20 MiB** (20 971 520 bytes). Deleting a file frees its space.
- A file name is 1 to 255 characters long and contains no control characters (U+0000 to U+001F and U+007F).
  Every other character is allowed: spaces, punctuation, quotes and non-ASCII letters, for example
  `Faktura nr 7 (żółć).pdf` or `"final" v2; really.docx`.
- A share link lives from 1 minute to 7 days: `expiresInMinutes` is an integer from 1 to 10080.

## Routes

### `GET /health`

`200 { "ok": true }`. No key needed.

### `POST /files?name=<name>`

Uploads one file. The request body is the file's content: raw bytes, stored exactly as sent. Clients send it either
with a `Content-Length` header or with `Transfer-Encoding: chunked`. The name is URL-encoded in the query string.

- `201 { "id", "name", "size", "createdAt" }` - `id` is a string chosen by the service, `size` is in bytes.
- `400` - the name is missing or breaks the rules above.
- `413` - the file is larger than 5 MiB, or storing it would take the user over 20 MiB. Nothing is stored.

Every upload creates a new file with its own id, even when a file with the same name already exists; names do not
have to be unique, and users never affect each other's files.

### `GET /files`

`200 { "files": [ { "id", "name", "size", "createdAt", "links" } ] }` - all of the caller's files, newest first
(later `createdAt` first; among equal `createdAt`, the later upload first). `links` is the number of the file's
share links that still work. A user may have a few thousand files; the list is not paginated.

### `GET /files/:id`

Downloads the file: `200` with the stored bytes as the body. The browser saves the download under the file's name.
`404` when the caller has no file with this id.

### `DELETE /files/:id`

`204` - the file is deleted, together with all of its share links. `404` when the caller has no file with this id.

### `POST /files/:id/links`

Creates a share link for one of the caller's files. Request body (JSON): `{ "expiresInMinutes": 60 }`.

- `201 { "token", "url", "expiresAt" }` - `url` is the path `/d/<token>`; `expiresAt` is the creation time plus
  `expiresInMinutes`.
- `400` - the body is not JSON or `expiresInMinutes` is not an integer from 1 to 10080.
- `404` - the caller has no file with this id.

A file may have any number of links.

### `GET /d/:token`

Downloads the shared file without an API key, exactly like `GET /files/:id` does for the owner. A link works until
its `expiresAt` (from that moment on it no longer works), until it is deleted, or until its file is deleted.
`404` for a link that does not exist or no longer works.

### `DELETE /links/:token`

`204` - the link stops working. `404` when the caller has no link with this token.
