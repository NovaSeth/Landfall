# contacts: specification

Contact lists for our sales teams. Sales people keep their leads in spreadsheets; this service lets them upload
such a list as a CSV file, keeps one contact per e-mail address for the whole team, lets them search the team's
contacts and gives the whole list back as a CSV file that they open in Excel.

Every user belongs to exactly one team. A team's contacts are shared by all its members; other teams never see them.

## Running the service

`createServer(deps)` in `src/server.js` returns an `http.Server`; the caller decides when to listen. All state
and all outside effects go through `deps`:

| dependency | what it is |
| --- | --- |
| `store` | The contact store, `createStore()` from `src/store.js` (see below). All contacts and import reports live there. |
| `apiKeys` | `createApiKeys()` from `src/api-keys.js`. `apiKeys.whoFor(key)` returns `{ userId, teamId }` for a valid API key, or `null`. |
| `clock` | `clock.now()` returns the current time in milliseconds since the epoch. Every timestamp comes from it. |
| `ids` | `ids()` returns a new unique id (a string) on every call. Every contact id and import id comes from it. |
| `logger` | `logger.info(message, fields)`, `logger.warn(...)`, `logger.error(...)`. Optional; silent by default. |
| `config` | `{ maxImportBytes }`: the largest import body accepted, 8 MiB (8 388 608 bytes) when not given. |

### `store`

Behaves like the document database used in production: every method is asynchronous and returns copies, so an
object read from the store is a snapshot, not a live object. It keeps documents by id and has no other index.

- `insertContact(contact)` stores a new contact (an object with an `id`) and resolves to a copy of it.
- `getContact(id)` resolves to the contact or `null`.
- `updateContact(id, changes)` sets the given fields and resolves to the updated contact, or `null` when there is
  no such contact. The `id` of a contact never changes.
- `listContacts(teamId)` resolves to an array of every contact whose `teamId` is `teamId`, in no particular order.
- `insertImport(report)` stores an import report (an object with an `id`) and resolves to a copy of it.
- `getImport(id)` resolves to the import report or `null`.

## Contacts

A contact is stored as `{ id, teamId, email, name, company, phone, tags, createdAt }`:

- `id` comes from `ids()`; `teamId` is the team of the user whose import created the contact.
- `email` is kept in lower case. Within a team there is at most one contact per address.
- `name`, `company` and `phone` are strings, `""` when unknown. `tags` is an array of strings, `[]` when there are none.
- `createdAt` is the moment the contact was created, in ISO 8601 (`new Date(clock.now()).toISOString()`).

In responses a contact is `{ "id", "email", "name", "company", "phone", "tags", "createdAt" }`.

**Valid address.** After leading and trailing white space is removed, an address is valid when it is at most 254
characters long, contains no white space, and contains exactly one `@` with at least one character before it; the
part after the `@` contains at least one `.` and neither begins nor ends with `.`.

## Conventions

- Responses are JSON (`content-type: application/json`), except the export.
- Errors are `{ "error": "<message>" }` with the status code given below. Unknown routes answer 404.
- Authentication: `Authorization: Bearer <api key>`. Every route except `/health` is *signed in*: it answers 401
  when the header is missing or the key is unknown. The caller's team is the `teamId` that `whoFor` returns.

## Routes

### `POST /contacts/import` (signed in)

The body is a CSV file in UTF-8 with `content-type: text/csv` (parameters such as `; charset=utf-8` are allowed).

- 415 when the content type is not `text/csv`.
- 413 when the body is larger than `maxImportBytes`.
- 400 when the body is empty or the header has no `email` column.

The first line of the file is the header: it names the columns, in any order, and the names are matched
case-insensitively. The columns the service uses are `email` (required), `name`, `company`, `phone` and `tags`.
Every following record is one row. Leading and trailing white space is removed from every value. A row with fewer
values than the header has empty values for the missing columns. A row whose values are all empty is ignored.
`tags` is a list separated by `;`: the parts, with leading and trailing white space removed, empty parts dropped.

Each row is handled on its own:

- A row whose `email` is empty or not a valid address is skipped: it is counted in `skipped` and reported in
  `errors` as `{ "line", "message" }`, where `line` is the number of the line in the file on which the row starts
  (the header is line 1). The other rows are still imported.
- E-mail addresses are compared case-insensitively. When the file names one address in several rows, only the last
  of those rows is used; the earlier ones are ignored and not counted.
- When the caller's team already has a contact with the row's address, every column of the row that is present
  and non-empty replaces the contact's value (`tags` replaces the whole list); empty values keep what the contact
  had. The row counts as `updated`, even when nothing changed.
- Otherwise a new contact is created with a new id, the caller's team, `createdAt` from the clock and the row's
  values (missing ones `""` or `[]`). The row counts as `created`.

The service stores the import report with `insertImport` and answers 200 with it:

`{ "importId", "createdAt", "created", "updated", "skipped", "errors" }`, with `errors` in the order of `line`.

### `GET /imports/:id` (signed in)

- 200 with the report of that import, in the same form as the answer to the import.
- 404 when there is no import with this id.

### `GET /contacts?q=&page=&pageSize=` (signed in)

Lists the contacts of the caller's team, sorted by `email` in ascending order (code-unit order, as JavaScript's
`<` compares strings). All parameters are optional.

- `q` keeps only the contacts whose `name`, `email` or `company` contains the text `q`, compared
  case-insensitively. An empty or missing `q` keeps every contact.
- `page` is an integer from 1 (the default); `pageSize` an integer from 1 to 100, 25 by default.
- 200 `{ "contacts": [...], "total" }`: the contacts of the requested page and the number of all contacts that
  match `q`. A page after the last one has no contacts.
- 400 when `page` or `pageSize` is given and is not an integer in its range.

### `GET /contacts/export` (signed in)

- 200 `content-type: text/csv; charset=utf-8` with `content-disposition: attachment; filename="contacts.csv"`.
  The body is a CSV file: a header `email,name,company,phone,tags,createdAt` and one record per contact of the
  caller's team, sorted like the list. `tags` is written as the tags joined with `;`.

### `GET /health` (public)

- 200 `{ "ok": true }`.
