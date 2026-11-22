# site-previews: specification

Preview hosting for the static sites our teams build. A signed-in user creates a site, uploads the built site as a
gzip-compressed tar archive, and the service publishes it at `<baseUrl>/s/<site>/`. Every upload is a new deploy of
the site; the owner can list a site's deploys and make an earlier one live again.

## Running the service

`createServer(deps)` in `src/server.js` returns an `http.Server`; the caller decides when to listen. All state and
all outside effects go through `deps`:

| dependency | what it is |
| --- | --- |
| `root` | Absolute path of a directory that belongs to the service. It exists and is empty when `createServer` is called. Every file the service writes lives below it, arranged as the service likes. |
| `apiKeys` | `createApiKeys()` from `src/api-keys.js`. `apiKeys.userFor(key)` returns the user id (a string) that owns an API key, or `null`. |
| `clock` | `clock.now()` returns the current time in milliseconds since the epoch. Every timestamp comes from it. |
| `ids` | `ids.next()` returns a new deploy id: a string of letters, digits and `-`, never the same twice. Every deploy id comes from it. |
| `logger` | `logger.info(message, fields)`, `logger.warn(...)`, `logger.error(...)`. Optional; silent by default. |
| `config` | `{ baseUrl }`: the public origin of the service, for example `https://preview.example` (no trailing slash). |

Site and deploy records may be kept in memory: the service does not have to survive a restart.

## Conventions

- Requests and responses are JSON (`content-type: application/json`), except the archive upload and published files.
- Errors are `{ "error": "<message>" }` with the status code given below. Unknown routes answer 404.
- On a route that takes a JSON body, a body that is missing, larger than 16 KiB or not valid JSON is answered with 400.
- Authentication: `Authorization: Bearer <api key>`. A route marked *signed in* answers 401 when the header is
  missing or the key is unknown. Routes marked *owner* are signed in and answer 404 when there is no such site and
  403 when the site belongs to another user.

## Sites

A site name is 3 to 40 characters long and is made of the lowercase letters `a-z`, the digits `0-9` and single
hyphens between them: it never starts or ends with `-` and never has two in a row (`docs`, `team-blog-2`). Names are
unique across all users.

### `POST /sites` (signed in)

Body `{ "name": "..." }`. 201 `{ "name", "url" }`, where `url` is `<baseUrl>/s/<name>/`. 400 when `name` is missing
or not a valid name, 409 when a site with this name exists.

### `DELETE /sites/:site` (owner)

204 without a body. The site and all of its deploys are removed, together with every file the service kept for them.
`/s/<site>/` answers 404 from then on, and anyone may create a site with this name again.

## Deploys

### `POST /sites/:site/deploys` (owner)

The body is the archive described below; clients send `content-type: application/gzip`, but the service does not
depend on it.

- 201 `{ "deployId", "files", "bytes", "createdAt" }`: `deployId` from `deps.ids`, `files` the number of published
  files, `bytes` their total size, `createdAt` the time of the upload (ISO 8601). The new deploy is live at once.
- 413 when the body is larger than 10 MiB (10,485,760 bytes), when the archive publishes more than 2000 files, or
  when the published files hold more than 50 MiB (52,428,800 bytes) in total.
- 400 when the body is not gzip, when what it holds is not a tar archive as described below or ends early, and when
  the archive holds no file.

### Archive format

The body is a gzip stream (RFC 1952) of a POSIX tar archive: ustar headers with pax extended headers, as written by
`tar --format=posix` or bsdtar. An archive is a sequence of 512-byte blocks. Each entry is a header block followed by
the entry's data, padded with zero bytes to a multiple of 512. The archive ends with two blocks of zero bytes;
whatever follows them is ignored.

Header fields (offset, length): `name` (0, 100), `mode` (100, 8), `uid` (108, 8), `gid` (116, 8), `size` (124, 12),
`mtime` (136, 12), `chksum` (148, 8), `typeflag` (156, 1), `linkname` (157, 100), `magic` (257, 6), `version`
(263, 2), `uname` (265, 32), `gname` (297, 32), `devmajor` (329, 8), `devminor` (337, 8), `prefix` (345, 155).

- Text fields are UTF-8, ended by a NUL byte unless they fill the whole field. Number fields hold octal digits,
  possibly with leading spaces or zeros, ended by a NUL or a space.
- `magic` is `ustar` followed by a NUL byte, `version` is `00`.
- `chksum` is the sum of all 512 header bytes as unsigned numbers, counting the 8 bytes of `chksum` itself as
  spaces. A header with another magic or a checksum that does not match is not a tar header.
- The entry's path is `prefix + "/" + name` when `prefix` is not empty, otherwise `name`.
- `typeflag`: `0` or a NUL byte is a regular file; `5` a directory; `2` a symbolic link, whose target is in
  `linkname`; `1` a hard link to the file archived earlier under the path in `linkname`; `x` a pax extended header
  that applies to the next entry; `g` a pax global header, which is ignored. Entries of any other type are skipped.
- The data of an `x` entry is a series of records `"<length> <key>=<value>\n"`, where `<length>` is the decimal
  length of the whole record, itself and the newline included. The record `path` replaces the next entry's path,
  `linkpath` its `linkname`, and `size` its size. Other keys are ignored.

### Publishing an archive

- Paths are relative to the site's root. A leading `./` is ignored, and so is a trailing `/` on a directory.
  Directories are created as needed, whether or not the archive has entries for them.
- When the archive holds the same path twice, the later entry replaces the earlier one.
- A symbolic link is published as a symbolic link: a request whose path goes through it is served from what its
  target names, read relative to the directory that holds the link, the way a web server that follows symbolic
  links does.
- A hard link publishes, under its own path, the same content as the file it links to.
- `files` counts the published regular files and hard links (a path archived twice counts once), and `bytes` adds up
  their sizes; the limits of 2000 files and 50 MiB apply to these two numbers.

### `GET /sites/:site/deploys` (owner)

200 `{ "deploys": [ { "deployId", "files", "bytes", "createdAt", "live" }, ... ] }`, newest first. `live` is `true`
for the deploy that is published now and `false` for the others.

### `POST /sites/:site/rollback` (owner)

Makes an earlier deploy live again. Body `{ "deployId": "..." }`.

- 200 `{ "deployId" }`; from then on the site serves that deploy's files.
- 400 when `deployId` is missing or not a string, 404 when there is no deploy with this id.

## Published files

### `GET /s/:site/<path>` (public)

`<path>` is the rest of the URL path, percent-decoded, and names a file of the site's live deploy. An empty `<path>`
or one that ends in `/` means the `index.html` of that directory. The query string is ignored. `GET /s/:site`
without the slash answers 301 with `Location: /s/<site>/`.

- 200 with the file's content and a `content-type` chosen by the file's extension, compared in lower case:

  | extension | content-type |
  | --- | --- |
  | `.html` | `text/html; charset=utf-8` |
  | `.css` | `text/css; charset=utf-8` |
  | `.js` | `text/javascript; charset=utf-8` |
  | `.json` | `application/json` |
  | `.svg` | `image/svg+xml` |
  | `.png` | `image/png` |
  | `.jpg`, `.jpeg` | `image/jpeg` |
  | `.txt` | `text/plain; charset=utf-8` |
  | anything else | `application/octet-stream` |

- 404 when there is no such site, the site has no live deploy, or the deploy has no such file (a path that names a
  directory included).

### `GET /health` (public)

200 `{ "ok": true }`.
