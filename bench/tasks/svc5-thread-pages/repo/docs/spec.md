# threads: specification

The API of a small community forum: boards, threads in boards, replies in threads, and a member directory. The apps
show long lists a page at a time ("load more").

## Running the service

`createServer(deps)` in `src/server.js` returns an `http.Server`; the caller decides when to listen.

| dependency | what it is |
| --- | --- |
| `store` | `createStore()` from `src/store.js`: the database client. Collections `threads` and `replies`. Every method is asynchronous and returns copies; `nextSeq()` gives increasing numbers. |
| `members` | `createMembers()` from `src/members.js`. `members.userFor(token)` gives the member `{ id, name, email, role, joinedAt, number }` of a sign-in token or `null`; `members.list()` gives every member in the order they joined (`number` 1, 2, 3, ...). `role` is `member` or `moderator`. |
| `clock` | `clock.now()`: the current time in milliseconds since the epoch. Every timestamp comes from it. |
| `logger` | `logger.info/warn/error(message, fields)`. Optional. |
| `config` | `{ boards: [{ id, name, members }] }`. `members` is `null` for a board everyone may use, or the list of member ids allowed on a private board. |

## Conventions

- Every route except `GET /health` needs `Authorization: Bearer <token>`; 401 without a valid token.
- Requests and responses are JSON; errors are `{ "error": "<message>" }`. A body that is missing, larger than 64 KiB
  or not a JSON object answers 400.
- Moderators may use every board. Other members may use public boards and the private boards that list them; for
  anyone else a private board, its threads and their replies do not exist (404).

## Boards and threads

- `GET /boards` answers 200 `{ "boards": [{ "id", "name" }] }`: the boards the member may use.
- `POST /boards/:board/threads` with `{ "title", "body" }` (title 1 to 200 characters, body 1 to 10000) starts a
  thread. Title and body must be strings that are not blank; the title is stored without surrounding white space. 201 `{ "id", "board", "title", "body", "author", "createdAt" }`; `author` is the member id.
- `GET /boards/:board/threads` lists the board's threads, newest first, a page at a time (see Paging).
  200 `{ "threads": [...], "next" }`.

## Replies

- `POST /threads/:id/replies` with `{ "body" }` (1 to 10000 characters, not blank). 201 `{ "id", "threadId", "author", "body",
  "hidden", "createdAt" }`.
- `GET /threads/:id/replies` lists the thread's replies in the order they were posted, a page at a time.
  200 `{ "replies": [...], "next" }`.
- `POST /replies/:id/hide` (moderators only, 403 for others) hides a reply: 204. Hidden replies are listed only to
  moderators, with `"hidden": true`; for everyone else they are not in the list.

## Members

`GET /members` lists the members in the order they joined, a page at a time: 200 `{ "members": [{ "id", "name",
"joinedAt" }], "next" }`.

## Paging

Every list takes `?limit=<n>&cursor=<c>`.

- `limit` is how many items a page holds at most: a positive whole number, 20 when not given. A `limit` that is not a
  positive whole number answers 400.
- A page is the first `limit` items of the list from where the previous page ended. When more items follow, `next`
  is a cursor (a string); passing it as `cursor` gives the following page. `next` is `null` on the last page.
- Paging through a list with the cursors gives every item exactly once and in order, whatever the items' timestamps
  (many may share a millisecond). Items added while someone pages appear in their place: a reply posted meanwhile
  comes at the end of the thread; a thread started meanwhile is at the top of the board, before the pages already
  seen, so it is not on the following pages.
- Order is exact: replies and members by when they were posted or joined, earliest first; threads latest first.
  Items with the same timestamp are told apart by the order the service recorded them (for members, their `number`):
  replies and members recorded earlier come first; of threads started in the same millisecond, the one recorded last
  comes first (it is the latest).

## Health

`GET /health` answers 200 `{ "ok": true }`.
