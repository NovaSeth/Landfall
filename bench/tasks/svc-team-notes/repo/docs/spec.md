# Team Notes: service specification

Team Notes lets a small team keep notes in a shared workspace. Every account belongs to exactly one workspace.
Signing up creates a new workspace with the new account as its admin; the admin then adds the other members.
A note is private to its author until the author shares it with other members of the workspace.

## Construction

`createServer(deps)` in `src/server.js` returns a Node `http.Server` that is not listening yet. `deps` holds every
dependency; the service uses nothing else that is global to the process.

| Dependency  | What it is |
|-------------|------------|
| `store`     | A store from `createStore()` in `src/store.js`. All of the service's data (accounts, workspaces, pending sign-ups, sessions, notes) lives in it and nowhere else, so several server instances given the same store behave as one service (we will run more than one behind a load balancer). |
| `clock`     | `{ now() }`, returns the current time in milliseconds since the epoch. The service takes every timestamp from it, never from `Date.now()`, so tests can freeze or advance time. |
| `passwords` | From `createPasswords()` in `src/passwords.js`: `hash(password)` resolves to a hash string, `verify(password, hash)` resolves to `true` or `false`. |
| `mailer`    | `{ send({ to, subject, text }) }` sends one plain-text e-mail; it may return a promise. |
| `logger`    | `{ info(message, details), error(message, details) }`, the operational log. |
| `config`    | `{ publicUrl }`, the base URL of the web app, for example `https://notes.example`, used in links inside e-mails. |

## Conventions

- Requests and responses are JSON (`content-type: application/json`). A request body is at most 64 KiB.
- Errors answer `{ "error": "<human readable message>" }` with a fitting status code; the main ones are listed per route.
- Authenticated routes take `Authorization: Bearer <token>` with a token from `POST /login`. A missing, unknown,
  expired or logged-out token answers 401.
- Ids are strings. Timestamps in responses are ISO 8601 strings in UTC.
- E-mail addresses are case-insensitive and are returned in lower case.
- An unknown route answers 404.

## Objects

- User: `{ "id", "email", "role" }`, where `role` is `"admin"` or `"member"`.
- Workspace: `{ "id", "name" }`.
- Note: `{ "id", "title", "body", "authorId", "workspaceId", "createdAt", "updatedAt" }`.

## Accounts

### POST /signup

Body `{ "email", "password", "workspace" }`: a valid e-mail address, a password of 10 to 200 characters and a
workspace name of 1 to 80 characters. Anything else answers 400.

Answers **202** `{ "status": "pending" }`. Nothing is created yet. The service e-mails the address a confirmation
message whose text contains the link `<publicUrl>/confirm?token=<token>`; the link is valid for 24 hours and works
once. The e-mail is sent before the response.

When the address already belongs to an account, that address is e-mailed a notice instead ("Someone tried to create
a Team Notes account with your address. If it was you, just log in.") and nothing else happens.

### POST /signup/confirm

Body `{ "token" }` with the token from the confirmation link. Creates the workspace with the name given at sign-up
and the account, with the password given at sign-up, as that workspace's admin. Answers **201**
`{ "user": User, "workspace": Workspace }`. An unknown, expired or already used token answers 400.

### POST /login

Body `{ "email", "password" }`. Answers **200** `{ "token", "user": User }` and starts a session that lasts 12 hours.
Wrong credentials answer 401.

### POST /logout

Authenticated. Ends the caller's session; the token stops working. Answers **204**.

### GET /me

Authenticated. Answers **200** `{ "user": User, "workspace": Workspace }`.

### POST /workspace/members

Authenticated; only for admins of the workspace (a member gets 403). Body `{ "email", "password", "role" }`, where
`role` is optional, `"member"` (the default) or `"admin"`, and the password follows the sign-up rules. Creates the
account in the caller's workspace with that initial password, which the admin passes on to the new colleague.
Answers **201** `{ "member": User }`. An address that already has an account answers 409; invalid input answers 400.

## Notes

All note routes are authenticated. Who may do what with a note:

| Caller                                         | Read | Edit | Delete | Share |
|------------------------------------------------|------|------|--------|-------|
| its author                                     | yes  | yes  | yes    | yes   |
| a member it is shared with as `editor`         | yes  | yes  | no     | no    |
| a member it is shared with as `reader`         | yes  | no   | no     | no    |
| an admin of the note's workspace               | yes  | only when shared as `editor` | yes | no |
| anybody else                                   | no   | no   | no     | no    |

A note the caller cannot read answers 404, exactly as if it did not exist. A note the caller can read but may not
change in the requested way answers 403.

### POST /notes

Body `{ "title", "body" }`. `title` is 1 to 200 characters (surrounding spaces are trimmed); `body` is optional
(default `""`) and at most 20,000 characters. The note belongs to the caller's workspace and the caller is its author;
`createdAt` and `updatedAt` are the current time. Answers **201** `{ "note": Note }`; invalid input answers 400.

### GET /notes?page=&pageSize=

Answers **200** `{ "notes": [Note], "page", "pageSize", "total" }`: the notes of the caller's workspace that the
caller can read, newest first by `createdAt`. `page` starts at 1 and defaults to 1; `pageSize` defaults to 20 and is
at most 100. `total` is the number of such notes across all pages. A `page` past the last one answers 200 with an empty
`notes` array. A `page` or `pageSize` that is not a positive integer answers 400.

### GET /notes/:id

Answers **200** `{ "note": Note }`.

### PATCH /notes/:id

Body `{ "title", "body" }`, either or both, with the limits of `POST /notes`; neither answers 400. Changes those
fields and sets `updatedAt` to the current time. Answers **200** `{ "note": Note }`.

### DELETE /notes/:id

Answers **204**.

### POST /notes/:id/share

Body `{ "email", "role" }`, where `role` is `"reader"` or `"editor"`. Only the author shares a note, and only with
another member of the author's workspace; any other address answers 400. Sharing again with the same member replaces
their role. Answers **200** `{ "shares": [{ "userId", "email", "role" }] }`, every share the note now has.

## Health

`GET /health` answers **200** `{ "ok": true }` without authentication.
