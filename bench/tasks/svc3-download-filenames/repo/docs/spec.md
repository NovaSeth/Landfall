# project-files: specification

Project documents for our offices: a signed-in user creates projects, uploads files to them, lists and downloads
the files, previews images and PDFs in the browser, and downloads a project's metadata as JSON and its file list
as CSV. People work in many languages, so project and file names are written in all sorts of scripts.

## Running the service

`createServer(deps)` in `src/server.js` returns an `http.Server`; the caller decides when to listen. All state and
all outside effects go through `deps`:

| dependency | what it is |
| --- | --- |
| `store` | `createStore()` from `src/store.js`: projects and files. Asynchronous, returns copies. |
| `apiKeys` | `createApiKeys()` from `src/api-keys.js`. `apiKeys.userFor(key)` returns the user id (a string) of an API key, or `null`. |
| `clock` | `clock.now()` returns the current time in milliseconds since the epoch. |
| `logger` | `logger.info(message, fields)`, `logger.warn(...)`, `logger.error(...)`. Optional; silent by default. |

## Conventions

- Every route but `/health` needs `Authorization: Bearer <api key>` and answers 401 without a known key.
- A project belongs to the user who created it. Every route under a project or a file answers 404 when it does not
  exist or belongs to someone else.
- JSON in and out (`content-type: application/json`) except uploads and downloads. Errors are `{ "error": "..." }`.
- **Names.** Project and file names are 1 to 255 characters of any kind except control characters (U+0000 to U+001F
  and U+007F to U+009F): spaces, punctuation, quotes, slashes and letters of every script are all fine
  (`Звіт за березень.pdf`, `Łódź – plan "B".docx`, `報告書.xlsx`, `Café menu.pdf`, `🚀 launch.png`). Names are
  stored and returned exactly as given.
- **Download names.** Every download tells the browser to save it under a name (`Content-Disposition`), and the
  browser must end up with exactly that name. What the name is is given per route below.

## Routes

### `POST /projects`

Body `{ "name" }`. 201 `{ "id", "name", "createdAt" }`; 400 when the name is not valid.

### `POST /projects/:id/files`

Uploads a file. The body is the file's content (at most 5 MiB; larger is 413). Headers:

- `X-Filename`: the file name, percent-encoded as UTF-8 (`Zvit%20%D0%B7%D0%B0.pdf`), required.
- `Content-Type`: the file's media type; `application/octet-stream` when missing.

201 `{ "id", "name", "type", "size", "createdAt" }`; 400 when `X-Filename` is missing, not valid percent-encoding
or not a valid name.

### `GET /projects/:id/files`

200 `{ "files": [ { "id", "name", "type", "size", "createdAt" } ] }`, oldest first.

### `GET /files/:id/download`

The file's content, with its media type, as an attachment. Download name: the file's name.

### `GET /files/:id/preview`

For viewing in the browser, only for `image/png`, `image/jpeg`, `image/gif` and `application/pdf`: the content with
that media type, shown inline (`Content-Disposition: inline`, with the file's name as the download name, used when
the user saves it). Any other type is 415.

### `GET /projects/:id/export`

The project's metadata as a JSON attachment: `{ "project": { "id", "name", "createdAt" }, "files": [ ...as in the
list ] }`. Download name: `<project name>.json`.

### `GET /projects/:id/report.csv`

The file list as a CSV attachment (`text/csv; charset=utf-8`): a header line `name,type,size,createdAt`, one line
per file, CRLF line ends, RFC 4180 quoting. Download name: `<project name> files.csv`.

### `GET /health`

200 `{ "ok": true }`.
