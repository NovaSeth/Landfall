# Wiki API

The company wiki. Pages live in spaces (`handbook`, `payroll`, `infra`); each space has members with a role:

| role | may |
| --- | --- |
| `viewer` | read pages and their revisions |
| `editor` | what a viewer may, and write pages |
| `owner` | what an editor may, and read the space's audit trail |

Spaces and their members come from the company directory (written with `store.putSpace`); this API does not change
them. Some spaces are private to a few people (`payroll`). A space can be **archived**: it stays readable but no
longer changes.

Every request is made by a signed-in person: `Authorization: Bearer <key>`; without a valid key the answer is 401.
docs/conventions.md describes errors, access, history, concurrent edits and the audit trail common to every route.

Space ids and page slugs are 1 to 64 of `a-z`, `0-9` and `-`, and start and end with a letter or digit. Revision ids
are `rev_` and 24 lower-case hex digits.

## Pages

A page is answered as
`{ "space", "slug", "title", "body", "revision": { "id", "number", "author", "createdAt" } }`: its current
content and the revision that holds it. `number` counts the revisions of the page from 1; `author` is the user id
that wrote the revision; `createdAt` is ISO 8601 from the clock. Page answers carry `ETag: "<revision id>"`.

### `GET /spaces/:space/pages/:page` (viewer)

- 200 with the page; 404 when the page does not exist.

### `PUT /spaces/:space/pages/:page` (editor)

Body `{ "title": "...", "body": "..." }`: `title` 1 to 200 characters, `body` up to 100 000 characters (Markdown,
stored as it is). Takes `If-Match` (docs/conventions.md, "Concurrent edits").

- 201 with the page when this created it, 200 when it edited it. Either way the content becomes a new revision.
- 409 `conflict` when the space is archived; 412 `precondition_failed` when `If-Match` does not name the current
  revision.

### `POST /spaces/:space/pages/:page/restore` (editor)

Body `{ "revisionId": "rev_..." }`: one of this page's revisions. Takes `If-Match`.

- 200 with the page: the title and body of that revision became a new revision, by the caller. Nothing in the
  history changes.
- 404 when the page does not exist or has no such revision; 409 `conflict` when the space is archived; 412
  `precondition_failed` when `If-Match` does not name the current revision.

## Revisions

### `GET /spaces/:space/pages/:page/revisions` (viewer)

- 200 `{ "revisions": [ { "id", "number", "title", "author", "createdAt" } ] }`, newest first; 404 when the page
  does not exist.

### `GET /spaces/:space/pages/:page/revisions/:revision` (viewer)

- 200 `{ "id", "number", "title", "body", "author", "createdAt" }`; 404 when the page has no such revision.

## Audit

### `GET /spaces/:space/audit` (owner)

- 200 `{ "entries": [ { "at", "actor", "action", "target" } ] }`, oldest first (docs/conventions.md, "Audit").

## `GET /health` (no key needed)

- 200 `{ "ok": true }`.
