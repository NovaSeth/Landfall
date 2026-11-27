# Feature flags: specification

Product teams switch features on for some of their users with flags. A flag belongs to a **project** (`shop`,
`blog`, ...). The **admin UI** creates and changes flags. The **SDKs** built into the projects' apps ask which
flags are on for a user, and some of those apps run in browsers.

Both clients were written against the legacy module (`src/legacy/flags.js`) and are not changing. Everything below,
odd parts included, is what they rely on. Where the legacy code and this document disagree, this document is the
contract.

## Running

`createServer(deps)` in `src/server.js` returns an `http.Server`. `deps`:

| dependency | what it is |
| --- | --- |
| `store` | The document store, `createStore()` from `src/store.js` (docs/store.md). All data lives there. |
| `auth` | `createAuth()` from `src/auth.js`. The app (docs/app.md) puts `auth.identify(token)` in `ctx.user`. See "Callers". |
| `clock` | `clock.now()` is the current time in ms since the epoch. |
| `logger` | `logger.info/warn/error(message, fields)`. Optional. |

There is one instance of the service; nothing else writes to the collections the module uses. The module owns its
collections and their shape. The legacy data is migrated by a script written after the port.

## Callers

`auth.identify(token)` gives one of:

- `{ kind: 'user', id: 'u-ola', projects: { shop: 'editor', blog: 'viewer' } }`: a person in the admin UI.
  `projects` maps project ids to the person's role in that project. A **viewer** may read a project's flags and
  audit trail. An **editor** may also change its flags.
- `{ kind: 'sdk', project: 'shop', env: 'prod' }`: an SDK key. It belongs to one project and one environment.
- `null` for anything else.

Environments are `dev`, `staging` and `prod`.

## Conventions

- Errors are `{ "error": "<CODE>" }` with the status and code given below.
- Without a valid token every route answers 401 `{ "error": "UNAUTHENTICATED" }`, before anything else.
- On the routes that change flags, a user whose roles include no `editor` role at all gets 403
  `{ "error": "FORBIDDEN" }`.
- A body that is missing or not valid JSON counts as a body of the wrong shape.

## Flags

| field | meaning |
| --- | --- |
| `key` | The flag's name, unique in its project: a letter, then up to 63 letters, digits, `_`, `.` or `-` (`new-checkout`, `Search.v2`). Case-sensitive. |
| `description` | text, at most 500 characters; default `""` |
| `enabled` | boolean; default `true`. A disabled flag is off for everyone. |
| `rollout` | per environment, the percentage (an integer 0 to 100) of users the flag is on for: `{ "prod": 25, "dev": 100 }`. A missing environment counts as 0. Default `{}`. |
| `overrides` | per user id, `"on"` or `"off"`, overriding the rollout: `{ "u-17": "on" }`. At most 1000 entries. User ids are 1 to 256 characters. Default `{}`. |
| `meta` | any JSON object the teams keep with a flag (ticket links, owners). At most 2048 bytes as JSON. Default `{}`. |
| `archived` | boolean. An archived flag can no longer change, and the SDKs no longer see it. |
| `version` | 1 when created, plus one for every change |
| `updatedAt` | ISO 8601 time of the last change, from the clock |

### Evaluation

For a flag, an environment `env` and a user id `user`:

1. A disabled flag is `"off"`.
2. When `overrides` has an entry for `user`, that entry is the answer.
3. Otherwise the user's **bucket** is `crc32(key + ":" + user) % 100`. Here crc32 is the standard CRC-32 (IEEE
   802.3, the one in zip and in `zlib.crc32`), taken over the UTF-8 bytes and read as an unsigned number. The flag
   is `"on"` when `bucket < rollout[env]`, and `"off"` otherwise. The SDKs cache these answers per user, so the
   bucket formula must not change: users would flip between on and off.

Answers are the strings `"on"` and `"off"`, never booleans.

## Admin routes

`:project` is the project id. In the order given, a route answers 401, then 403 (only on changing routes), then
the errors listed with it.

### `GET /projects/:project/flags`

200 `{ "flags": [ <flag>, ... ] }`: every flag of the project, archived ones included, sorted by key in **ordinal
order** (by UTF-16 code units, as JavaScript's default sort does: `"Zeta"` comes before `"alpha"`).

### `GET /projects/:project/flags/:key`

200 with the flag. 404 `NO_SUCH_FLAG`.

### `PUT /projects/:project/flags/:key`: create or replace

Body `{ "description", "enabled", "rollout", "overrides", "meta" }`, each optional. Fields not given take their
default, and other fields in the body are ignored. Errors, in this order:

1. 400 `BAD_KEY` when the key does not have the form above.
2. 400 `BAD_FLAG` when the body is not an object or a field breaks the rules in the table.
3. 423 `FLAG_ARCHIVED` when the flag exists and is archived.

Otherwise the flag gets the given fields (a new flag gets `version` 1, `archived` false; an existing one keeps
its key and gets `version + 1`). The answer is **200** with the flag, for a new flag too: the UI checks for 200.

### `PATCH /projects/:project/flags/:key`: change some fields

Body: any of the fields of PUT. `description` and `enabled` are replaced. `rollout`, `overrides` and `meta` are
**merged**: each entry in the body sets that entry, and an entry whose value is `null` removes it. For `meta` the
merge goes into nested objects too: `{ "meta": { "owner": { "team": "growth" } } }` changes `meta.owner.team` and
keeps the rest of `meta.owner`, and `null` at any depth removes that entry. Errors in this order: 400 `BAD_KEY`,
404 `NO_SUCH_FLAG`, 400 `BAD_FLAG` (the body is checked, and so is the flag after the merge, against the rules of
the table), 423 `FLAG_ARCHIVED`. Otherwise 200 with the flag, `version + 1`.

### `POST /projects/:project/flags/:key/archive`

No body. 400 `BAD_KEY`, 404 `NO_SUCH_FLAG`, 423 `FLAG_ARCHIVED` when already archived. Otherwise 200 with the
flag, `archived` true and `version + 1`.

### `GET /projects/:project/audit`

200 `{ "entries": [ ... ] }`, **oldest first**: one entry for every successful PUT, PATCH and archive in the
project, `{ "seq", "at", "by", "action", "key", "version" }`. `seq` counts 1, 2, 3, ... per project. `at` is the
ISO 8601 time. `by` is the id of the user who made the change. `action` is `"put"`, `"patch"` or `"archive"`, and
`version` is the flag's version after the change.

## SDK route

### `GET /sdk/:project/flags?user=<id>`

Needs an SDK key: 401 `UNAUTHENTICATED` for anything else. 400 `USER_REQUIRED` when `user` is missing, empty or
longer than 256 characters. 200 `{ "project", "env", "user", "flags": { "<key>": "on" | "off", ... } }` with
every flag of the project that is not archived, evaluated for the key's environment.

### `GET /health`

200 `{ "ok": true }` (already in `src/server.js`).
