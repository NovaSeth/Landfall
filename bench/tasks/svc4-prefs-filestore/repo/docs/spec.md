# Preferences: specification

Our apps (the web editor, the mobile app, the desktop client) keep per-user preference documents in this service:
the editor theme, the last opened project, notification settings. Each app owns one or more **namespaces** and keeps
one JSON document per user in each of them. Support staff can read a user's documents when they help that user.

The apps were built against the old module (`src/legacy/prefs.js`), and they rely on everything below, including
the parts that look odd. This document describes that behaviour. None of it may change in the port.

## Running the service

`createServer(deps)` in `src/server.js` returns an `http.Server` and mounts the routes with
`registerPrefs(router, deps)` from `src/prefs.js`.

| dependency | what it is |
| --- | --- |
| `files` | `createFileStore({ root })` from `src/file-store.js`. Every document lives in it. How keys are laid out is up to the module, and other modules of the service share the same root. |
| `users` | `createUsers()` from `src/users.js`. The router turns `Authorization: Bearer <token>` into `ctx.user` (`{ id, name, admin }`). |
| `clock` | `clock.now()`: the current time in milliseconds since the epoch. |
| `logger` | `{ info, warn, error }`, optional. |

User ids come from the company directory. They are opaque strings such as `u-1042`, `user-anna` or `acme/anna`.
The service runs as a single process.

## Namespaces

A namespace is **any string of 1 to 64 characters** (counted as Unicode code points, `[...name].length`) without
control characters (U+0000 to U+001F and U+007F to U+009F). The apps use names such as `editor`,
`com.acme.mobile/v2`, `desktop client` and `Ärger-Filter`. Names are case-sensitive and compared exactly. In a URL
a namespace is one path segment, percent-encoded: `/prefs/com.acme.mobile%2Fv2`. (The names `.` and `..` cannot be
used. URL processing resolves them as dot segments before a request reaches the module.)

A namespace that breaks these rules answers 400 `BAD_INPUT`.

## Documents

```json
{ "namespace": "editor", "version": 3, "updatedAt": 1772438400, "data": { "theme": "dark", "fontSize": 14 } }
```

- `data` is a JSON object: the preferences themselves.
- `version` starts at 1 with the first write and grows by one with every write.
- **`updatedAt` is in Unix seconds, rounded down** (`Math.floor(clock.now() / 1000)`), not in milliseconds. The
  mobile app depends on that.
- Every answer that carries a document also has the header **`ETag: W/"<version>"`** (a weak ETag, for example
  `W/"3"`).
- The JSON of `data` (`JSON.stringify(data)`) is at most 16 KiB (16384 bytes in UTF-8). A write that would make it
  larger answers **413 `DOCUMENT_TOO_LARGE`** and changes nothing.
- **A namespace without a document is not an error.** Reading it answers 200 with
  `{ "namespace": "<name>", "version": 0, "updatedAt": null, "data": {} }` and `ETag: W/"0"`.

### Conditional writes

`PUT`, `PATCH` and `DELETE` take an optional `If-Match` header. Apps send back the ETag exactly as they received it.
When the header is present and is not exactly the current ETag of the document (`W/"0"` when there is none), the
write answers **412 `VERSION_MISMATCH`** and changes nothing. Without the header the write always goes ahead.

## Conventions

- Bodies are JSON. Errors are `{ "error": { "code": "<CODE>", "message": "<text for people>" } }`. Clients act on
  the status and code. The message is free text.
- Every route answers 401 `UNAUTHENTICATED` without a valid bearer token.
- The router (`src/router.js`) answers by itself for unknown routes, bodies that are not JSON and bodies over 16 KiB.

## Routes for the signed-in user

All of these act on the documents of `ctx.user.id`.

### `GET /prefs`

The user's namespaces that have a document: `200 { "namespaces": [ { "namespace", "version", "updatedAt" }, ... ] }`.
They are **sorted by UTF-16 code units** (plain JavaScript string comparison), so `Zeta` comes before `alpha` and
`alpha` before `Ärger-Filter`.

### `GET /prefs/:namespace`

200 with the document (or the empty one, see above) and its ETag.

### `PUT /prefs/:namespace`

The body is the new `data`, a JSON object. It replaces the whole document. 200 with the new document and its ETag.

- 400 `BAD_INPUT` when the body is missing or not a JSON object (an array, a string, a number, `null`).

### `PATCH /prefs/:namespace`

The body, a JSON object, is merged into `data`. A document that does not exist yet starts as `{}`. Rules, key by key:

- `null` deletes the key.
- When both the old and the new value are objects (not arrays), they are merged by these same rules, at any depth.
- Anything else replaces the old value: arrays are replaced whole, not merged.

200 with the new document and its ETag. 400 `BAD_INPUT` as for PUT.

### `DELETE /prefs/:namespace`

Removes the document. **204 also when there was none.** Afterwards the namespace reads as the empty document again,
and the next write starts at version 1.

## Routes for support staff

Only for users with `admin: true`. Everyone else gets **403 `FORBIDDEN`**, including for their own user id. Both
routes read and never change anything.

### `GET /users/:userId/prefs`

The namespaces of that user, as `GET /prefs` shows them. An unknown user has none.

### `GET /users/:userId/prefs/:namespace`

That user's document, as `GET /prefs/:namespace` shows it, with its ETag.

### `GET /health`

200 `{ "ok": true }`. Already in `src/server.js`.
