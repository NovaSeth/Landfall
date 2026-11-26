# helpdesk-attachments: files on support tickets

Customers and support agents attach files (screenshots, logs, invoices) to support tickets. The help-desk UI, a web
app that customers and agents use in their browsers, uploads files, lists them on the ticket page and links to
the downloads. It relies on the API exactly as it behaves today, including the parts that look odd. This document
is the contract; it describes the module as it runs in `legacy/` and as it must keep behaving on the new app kit,
document store and blob store.

## Running the service

`createServer(deps)` in `src/server.js` returns an `http.Server`; the caller decides when to listen.

| dependency | what it is |
| --- | --- |
| `db` | `createDb()` from `src/db.js`, the document store (see the comments in that file). Attachment metadata lives there. |
| `blobs` | `createBlobStore()` from `src/blobs.js` (see the comments in that file). File contents live there. |
| `auth` | `auth.lookup(token)` returns `{ user, role }` for a session token, or `null`. `user` is the user's id (a string, e.g. `u-cara`); `role` is `agent` or `customer`. |
| `tickets` | `tickets.canAccess(user, ticketId)` resolves to `true` when the user may see the ticket (agents see every ticket, customers their own). `user` is the user id from `auth.lookup`. |
| `clock` | `clock.now()`: the current time in milliseconds since the epoch. Every time comes from it. |
| `logger` | `logger.info/warn/error(message, fields)`. Optional. |

The module registers its routes in `registerAttachments(app, deps)` (`src/attachments.js`).

## Authentication and errors

Every route needs `Authorization: Bearer <session token>`; a missing or unknown token answers 401
`{ "error": "unauthenticated" }`. A ticket the user may not see answers as if it did not exist: 404
`{ "error": "not_found" }`.

Errors are `{ "error": "<code>" }`: `unauthenticated` (401), `not_found` (404), `bad_name` (400), `empty` (400),
`too_large` (413, with `"limit": 5242880`), `forbidden` (403), `deleted` (410), `internal` (500).

## The attachment

```json
{ "id": "...", "ticket": "T-1042", "name": "Screenshot 2026-11-02.png", "content_type": "image/png", "size_kb": 312, "uploaded_by": "u-cara", "uploaded_at": "2026-11-02T09:30:00.000Z", "deleted": false }
```

- `id`: an opaque string chosen by the service; the UI only passes it back.
- `name`: the file name as the user's browser sent it, kept exactly.
- `content_type`: the request's `Content-Type` as it was sent, or `application/octet-stream` when there was none.
- `size_kb`: the size in KiB, **rounded up** (1 byte is 1, 1024 bytes are 1, 1025 bytes are 2).
- `uploaded_at`: the clock's time of the upload.

## Routes

### `POST /tickets/:ticket/attachments?name=<file name>`

The request body is the file itself (not JSON, not multipart). Checked in this order:

1. the token (401), access to the ticket (404);
2. `name`: required, 1 to 255 characters, no control characters (U+0000 to U+001F and U+007F); otherwise 400
   `bad_name`;
3. the size: at most 5 MiB (5242880 bytes), otherwise 413 `{ "error": "too_large", "limit": 5242880 }`; an empty body
   is 400 `empty`.

201 with the attachment.

### `GET /tickets/:ticket/attachments`

200 `{ "attachments": [ ... ] }` with every attachment of the ticket, oldest `uploaded_at` first, attachments uploaded
at the same time ordered by name **ignoring case**. Deleted attachments stay in the list with `"deleted": true` (the
UI shows "file removed"); their other fields are unchanged.

### `GET /attachments/:id`

200 with the file's bytes, `Content-Type` as stored, and `Content-Disposition` telling the browser how to treat the
file and to save it under its `name`: `inline` when the content type (its part before any `;`, ignoring case) is
`image/png`, `image/jpeg` or `image/gif`, so screenshots show on the ticket page; `attachment` for every other type.
A deleted attachment answers 410 `deleted`; an unknown id 404 `not_found`.

### `DELETE /attachments/:id`

Checked in this order: the token (401), the attachment and access to its ticket (404), deleted already (410), then
who asks: the user who uploaded it or any agent may delete; anyone else 403 `forbidden`. 204 without a body; from
then on downloads answer 410 and the list shows the tombstone.

### `GET /health`

200 `{ "ok": true }` (already in place).
