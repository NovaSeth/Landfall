# score-library: specification

The sheet-music library of the Riverside Community Choir. The scores, rehearsal tracks and MIDI files live in a
folder tree on the choir's server; the same folder is also synchronised with the choir's shared drive, so the
librarian can add files there as well. Singers browse the folders in their browser and open the files; the
librarian can also upload, replace and delete files through the website.

## Running the service

`createServer(deps)` in `src/server.js` returns an `http.Server`; the caller decides when to listen.

| dependency | what it is |
| --- | --- |
| `root` | Absolute path of the library folder on disk. |
| `sessions` | `createSessions()` from `src/sessions.js`. `sessions.lookup(token)` returns `{ userId, role }` (`role` is `'singer'` or `'librarian'`) or `null`. |
| `logger` | `logger.info(message, fields)`, `logger.warn(...)`, `logger.error(...)`. Optional; silent by default. |

## The library

The library is the folder tree under `root`. A file's path in the library is its path under `root`: the file
`root/Mozart/Ave Verum Corpus.pdf` is the file `Ave Verum Corpus.pdf` in the folder `Mozart`.

**Names.** A name (of a file or a folder) is 1 to 200 bytes of UTF-8 and contains no `/`, no `\` and no control
character (U+0000 to U+001F, U+007F). Any other character may appear: spaces, accents, other scripts, and
punctuation such as `#`, `?`, `%`, `&`, `+`, `'`, `(`, `)`. A name that starts with `.` is hidden: hidden files and
folders (the librarian's notes, the shared drive's own files) are never listed, served, replaced or deleted, and
nobody can create one. Names are compared exactly (no case folding, no Unicode normalisation).

**Addresses.** Everything in the library has an address under `/library/`: the names on its path, each
percent-encoded (RFC 3986), separated by `/`. The address of `Mozart/Ave Verum Corpus.pdf` is
`/library/Mozart/Ave%20Verum%20Corpus.pdf`; the top folder is `/library/`. A folder's address may end with `/` or
not. The service decodes percent-encoding when it reads an address; `+` is a plus sign, not a space.

## Signing in

A request is signed in when it carries the cookie `sid=<token>` and `sessions.lookup(token)` returns a session.
Every route except `/health` answers 401 when the request is not signed in. Uploading and deleting need the role
`librarian`; a singer gets 403.

## Routes

### `GET /library/<path>` (signed in; `HEAD` too)

- For a folder: 200 `text/html; charset=utf-8`, the folder's page. It has the folder's name as its heading (the top
  folder is called "Library"), a link to the parent folder (except on the top folder), and one link per entry that
  is not hidden: subfolders first, then files, each group ordered by name in code point order. The text of a link is
  the entry's name, followed by `/` for a folder; the link (`href`) is the entry's absolute address, starting with
  `/library/`, that leads back to that entry.
- For a file: 200 with the file's bytes and a `content-type` by its extension (case-insensitive): `.pdf`
  `application/pdf`, `.mid` and `.midi` `audio/midi`, `.mp3` `audio/mpeg`, `.musicxml` and `.xml`
  `application/vnd.recordare.musicxml+xml`, `.mxl` `application/vnd.recordare.musicxml`, `.txt`
  `text/plain; charset=utf-8`, anything else `application/octet-stream`. Every file answer carries
  `x-content-type-options: nosniff`.
- 404 (an HTML page) when the address names nothing in the library, or names something hidden.

### `PUT /library/<path>` (librarian)

The body is the file's content, at most 20 MiB. The file is created, or replaced when it exists; folders on the way
that do not exist yet are created.

- 201 `{ "path": "<path in the library>", "size": <bytes> }` when the file was created, 200 with the same body when it
  was replaced. `path` is the names joined with `/`, for example `Mozart/Ave Verum Corpus.pdf`.
- 400 when a name on the path is not a valid name or is hidden, or the path is empty.
- 409 when the path names an existing folder, or a name on the way is an existing file.
- 413 when the body is larger than 20 MiB. Nothing is written.

### `DELETE /library/<path>` (librarian)

- 204 when the file was deleted.
- 404 when there is no such file (or it is hidden); 409 when the path names a folder.

### `GET /health`

200 `{ "ok": true }`, without signing in.

Any other route answers 404.
