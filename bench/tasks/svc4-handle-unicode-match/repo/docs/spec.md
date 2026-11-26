# clubhouse: specification

The members' forum of our choir association. Members register with a handle and a password, post to the board,
mention each other with `@handle` and send each other direct messages. Members come from several countries and use
phones, tablets and laptops, so handles are written in many scripts.

## Running the service

`createServer(deps)` in `src/server.js` returns an `http.Server`; the caller decides when to listen.

| dependency | what it is |
| --- | --- |
| `store` | `createStore()` from `src/store.js`: the production database's interface (below). |
| `clock` | `clock.now()`: the current time in milliseconds since the epoch. |
| `logger` | `logger.info/warn/error(message, fields)`. Optional; silent by default. |

Before it answers its first request the service brings the stored data up to date with the migrations in
`src/migrations.js` (requests wait until they have run). A migration runs once per database.

### `store`

The interface of the production database client: every method is asynchronous and returns copies. The production
database holds every member who ever registered, in the record format below; the service has to work with them.

- Members: `{ id, handle, key, passwordHash, joinedAt }`. `handle` is the handle as the member registered it,
  `key` is what handles are looked up by. `insertMember(member)` resolves to `false` when a member with the same
  `key` exists (keys are unique). `memberByKey(key)`, `memberById(id)`, `listMembers()`,
  `updateMember(id, changes)` (fields other than `id` and `key`), `setMemberKey(id, key)` (resolves to `false`
  when another member has that key).
- Sessions: `putSession(token, session)`, `getSession(token)`.
- Posts: `insertPost(post)`, `listPosts()`.
- Inbox entries (mentions and messages): `addInboxEntry(memberId, entry)`, `inbox(memberId)`.
- Migrations: `appliedMigrations()`, `markMigrationApplied(id)`.

`src/passwords.js` hashes and verifies passwords (scrypt).

## Conventions

- Requests and responses are JSON. Errors are `{ "error": "<message>" }` with the status given below.
- A route that takes a body answers 400 when the body is missing, larger than 16 KiB or not valid JSON.
- *Signed in* routes need `Authorization: Bearer <token>`; 401 when it is missing or unknown.

## Handles

A handle is 1 to 20 characters: letters and digits of any script, combining marks, `.`, `_` and `-`, starting with
a letter or a digit. Handles are unique.

A handle is matched however the member's device writes it: case does not matter, and the same letters written in
a different Unicode normalization form (`ë` as one character, or as `e` followed by a combining diaeresis) are the
same handle. This holds everywhere a handle is given: signing in, profile addresses, mentions, messages, and when a
new member picks a handle that is already taken. Profiles, posts and the inbox show a handle the way its member
registered it.

These handles are reserved for the association and cannot be registered: `admin`, `administrator`, `moderator`,
`mod`, `support`, `staff`, `system`, `root`, `clubhouse`.

## Routes

### `POST /members`

Body `{ "handle", "password" }`. The password is 10 to 200 characters, any characters. 201 `{ "id", "handle" }`;
400 when the handle or password breaks the rules or the handle is reserved; 409 when the handle is taken.

### `POST /sessions`

Body `{ "handle", "password" }`. 200 `{ "token" }`; 401 `{ "error": "handle or password is wrong" }` when there is
no such member or the password does not match.

### `GET /members/:handle`

The public profile (`:handle` is percent-encoded UTF-8): 200 `{ "handle", "joinedAt", "posts" }` with the number of
posts; 404 when there is no such member.

### `POST /posts` (signed in)

Body `{ "text" }`, 1 to 2000 characters. 201 `{ "id", "author", "text", "mentions" }`. A mention is `@` followed by
a handle: the longest run of handle characters after the `@`, without trailing `.`, `_` or `-`. `mentions` lists
the handles (as registered) of the members mentioned, each once, in order of first mention; mentions of handles
that do not exist are ignored. Every mentioned member other than the author gets an inbox entry
`{ "type": "mention", "postId", "from": <author's handle>, "at" }`.

### `GET /posts`

200 `{ "posts": [ ... ] }`, oldest first.

### `POST /messages` (signed in)

Body `{ "to": <handle>, "text" }`, text 1 to 2000 characters. 201 `{ "ok": true }` and the recipient gets an
inbox entry `{ "type": "message", "from", "text", "at" }`; 404 when there is no such member.

### `GET /inbox` (signed in)

200 `{ "entries": [ ... ] }`, oldest first.

### `GET /health`

200 `{ "ok": true }`.
