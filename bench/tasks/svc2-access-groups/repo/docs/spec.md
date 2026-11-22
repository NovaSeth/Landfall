# doc-permissions: specification

The permission service of our document workspace. Each customer company is a tenant. Its users write documents
and share them with colleagues, with groups that the tenant's admins maintain here, and with groups that come from
the company's identity provider (IdP), such as Okta or Entra ID. Groups can contain other groups, so that
`Engineering` can hold `Backend` and `Frontend`, and a grant to `Engineering` reaches everyone in both.

## Running the service

`createServer(deps)` in `src/server.js` returns an `http.Server`; the caller decides when to listen. All state and
all outside effects go through `deps`:

| dependency | what it is |
| --- | --- |
| `store` | The record store, `createStore()` from `src/store.js` (see below). All groups, documents and grants live there. |
| `directory` | The company directory, `createDirectory()` from `src/directory.js` (see below). |
| `clock` | `clock.now()` returns the current time in milliseconds since the epoch. Every timestamp comes from it. |
| `newId` | `newId()` returns a new unique id (a string). Group and document ids come from it. |
| `logger` | `logger.info(message, fields)`, `logger.warn(...)`, `logger.error(...)`. Optional; silent by default. |

### `store`

Behaves like the database client used in production: every method is asynchronous and returns copies. Records live
in named collections (any name you choose) and are identified by their string `id` field.

- `insert(collection, record)` resolves to `true`, or to `false` when the collection holds a record with that `id`.
- `get(collection, id)` resolves to the record or `null`.
- `update(collection, id, changes)` sets the given fields and resolves to the updated record, or `null`.
- `remove(collection, id)` resolves to `true` when a record was removed, `false` when there was none.
- `list(collection, where)` resolves to the records whose fields equal every value in `where`, in insertion order.

### `directory`

- `userFor(apiKey)` returns the user who owns an API key, `{ id, tenant, admin }`, or `null`. `admin` is `true` for
  the admins of the user's tenant.
- `user(id)` returns the user with this id, `{ id, tenant, admin }`, or `null`.
- `groupsOf(userId)` resolves to the ids of the IdP groups the user is in now (strings, for example
  `"contractors"`). The production client asks the identity provider over the network on every call; it rejects
  when the identity provider cannot be reached.

## Conventions

- Requests and responses are JSON (`content-type: application/json`). Errors are `{ "error": "<message>" }`.
- On a route that takes a body, a body that is missing, larger than 64 KiB or not valid JSON is answered with 400.
- Every route except `/health` needs `Authorization: Bearer <api key>`; a missing header or an unknown key gets 401.
- Ids in a path are percent-decoded (clients encode them with `encodeURIComponent`).
- Timestamps are ISO 8601 strings in UTC, from the clock.

## Groups

A group belongs to a tenant and has an `id`, a `name` and `members`. A member is `{ "kind", "id" }`:

- `user`: a user of the directory, by user id;
- `group`: another group, by group id;
- `idp`: an IdP group, by its IdP id (1 to 200 characters; the service cannot list IdP groups, so any id is taken).

A user **belongs to** a group when the group has the user as a member, has as a member an IdP group that
`directory.groupsOf` lists for the user, or has as a member a group the user belongs to, at any depth.

Group names are strings of 1 to 100 characters after leading and trailing whitespace is removed (the trimmed name is
kept). Two groups of one tenant cannot have the same name.

Only the tenant's admins use the group routes; any other user gets 403. A group id that is not a group of the
caller's tenant is answered with 404.

- `GET /groups`: 200 `{ "groups": [{ "id", "name" }] }`, the tenant's groups sorted by name.
- `POST /groups` with `{ "name" }`: 201 with the group `{ "id", "name", "members": [] }`. 400 for an invalid name,
  409 when the tenant already has a group with that name.
- `GET /groups/:id`: 200 with the group; `members` are in the order they were added.
- `PATCH /groups/:id` with `{ "name" }`: renames the group, 200 with the group. 400 and 409 as for `POST`.
- `DELETE /groups/:id`: 204. The group is removed from every group that had it as a member, and every grant given
  to it is removed.
- `PUT /groups/:id/members/:kind/:memberId`: adds a member, 204. Adding a member that is already there is also 204.
  400 for a kind other than `user`, `group` and `idp`, or an invalid IdP id; 404 when the user or the group named by
  `memberId` does not exist.
- `DELETE /groups/:id/members/:kind/:memberId`: removes a member, 204 (also when it was not a member). 400 for an
  unknown kind.

## Documents

A document belongs to the tenant of the user who created it. It is answered as
`{ "id", "title", "body", "createdBy", "createdAt", "updatedAt" }`: `createdBy` is the creator's user id. `title`
is 1 to 200 characters after trimming (the trimmed title is kept); `body` is a string of at most 20000 characters.

**Permissions.** `view` lets a user read a document, `edit` also lets them change it, `manage` also lets them delete
it and change its grants. A grant gives one permission on one document to a subject `{ "kind", "id" }` of kind
`user`, `group` or `idp`; a grant applies to a user when the subject is that user, a group the user belongs to, or
one of the user's IdP groups. A grant can also be `deny`. A user's **effective permission** on a document is `none`
when any grant that applies to them is `deny`; otherwise it is the highest permission among the grants that apply
to them, or `none` when no grant applies. Being a tenant admin gives no permission on documents.

On the routes below, the answer is 404 when the document does not exist, belongs to another tenant, or the caller's
effective permission is `none`; 403 when the caller may view it but lacks the permission the route needs.

- `POST /docs` with `{ "title", "body" }` (`body` optional, default `""`): any signed-in user. 201 with the
  document; the creator gets a `manage` grant. 400 for an invalid title or body.
- `GET /docs`: 200 `{ "docs": [{ "id", "title", "permission" }] }`, the documents of the caller's tenant that the
  caller can view, with the caller's effective permission, sorted by title (ties by id).
- `GET /docs/:id` (view): 200 with the document and the caller's effective permission as `permission`.
- `PATCH /docs/:id` (edit) with `{ "title", "body" }`, at least one of them: 200 with the document, `updatedAt`
  set. 400 when neither is given or one is invalid.
- `DELETE /docs/:id` (manage): 204. The document and its grants are removed.
- `GET /docs/:id/grants` (manage): 200 `{ "grants": [{ "subject": { "kind", "id" }, "permission" }] }`.
- `PUT /docs/:id/grants` (manage) with `{ "subject": { "kind", "id" }, "permission" }`: gives the grant, replacing
  the subject's previous grant on this document. 200 with the grant. 400 for an unknown kind or permission (one of
  `view`, `edit`, `manage`, `deny`) or an invalid IdP id; 404 when the user or the group does not exist.
- `DELETE /docs/:id/grants/:kind/:subjectId` (manage): 204 (also when there was no such grant).

## Access check

`GET /access?user=<user id>&doc=<document id>` is for the tenant's admins (others get 403), for example to answer
"why can Ola not open this?". 200 `{ "user", "doc", "permission" }` with the user's effective permission on the
document (`none`, `view`, `edit` or `manage`). 400 when a parameter is missing; 404 when the user or the document
does not exist.

## Health

`GET /health` (no API key): 200 `{ "ok": true }`.
