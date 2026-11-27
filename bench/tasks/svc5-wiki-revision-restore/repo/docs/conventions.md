# Conventions

These are the rules every change keeps. `npm run lint` (`scripts/lint.js`) checks the ones marked **[lint]**; CI runs
it together with `npm test` and does not merge a change that fails either. The lint reads the source with comments
removed; string contents are kept.

## Modules

- **[lint]** Every `.js` file in `src/`, `test/` and `scripts/` starts with `'use strict';` (after any leading
  comments).
- **[lint]** Only Node's built-in modules, with the `node:` prefix, and relative paths may be required.
  `package.json` has no `dependencies`, `devDependencies`, `optionalDependencies` or `peerDependencies`.

## Layout

- `src/app.js` is the HTTP layer: it matches the route, authenticates, validates the input, reads `If-Match` and
  turns errors into answers. Nothing else deals with HTTP.
- `src/routes/<area>.js` declares the routes of one area. **[lint]** Each route module exports `routes`, an array,
  and is listed in `src/routes/index.js`. Validator rules shared by several route modules live in `src/schemas.js`.
- **[lint]** Route modules only declare routes and call services: the word `store` does not appear in them, they
  have no `req.` or `res.`, and they do not call `JSON.parse`.
- `src/services/<area>.js` holds the business rules and is the only place that uses the store.
- **[lint]** Every route module `src/routes/<area>.js` (other than `index.js`) has a test file
  `test/<area>.test.js`.

## The route table

A route is `{ method, path, auth, params?, query?, body?, handler }`. `handler(ctx)` gets
`ctx = { actor, input: { params, query, body }, ifMatch, services, clock, logger }` and resolves to
`{ status?, body, headers? }` (status 200 by default). The lint loads `src/routes/index.js` and checks the table:

- **[lint]** `method` is one of `GET`, `POST`, `PUT`, `PATCH`, `DELETE`; `path` starts with `/`; `handler` is a
  function; the same method and path appear only once.
- **[lint]** `auth` is `public` or `user` (any signed-in person; what they may do in a space is decided by the
  service, see "Access").
- **[lint]** A route whose path has `:name` segments declares `params` with a rule for every name.
- **[lint]** Every `POST`, `PUT` and `PATCH` route declares `body`, also when it takes no fields (`body: {}`).

## Input

All input passes through the shared validator, `src/validate.js`, by way of the `params`, `query` and `body` schemas
of the route: handlers only see `ctx.input`. The validator refuses fields the schema does not name, so a schema lists
exactly what a route accepts. An empty body counts as `{}`.

## Access

- Every service method that touches a space starts with `access.requireRole(actor, spaceId, role)` from
  `src/services/access.js`, with the role the route needs (docs/api.md). Someone who is not a member of the space
  gets 404 `not_found`, as if the space did not exist; a member whose role is too low gets 403 `forbidden`.
- Whatever a request names inside a space (a page, a revision) must belong to that space and page, or it is not
  found.
- Writes in an archived space answer 409 `conflict` and change nothing.

## History

- A page's history is append-only. Every change to a page's content is a new revision written with
  `store.savePageRevision`, authored by the person who made the change; revisions are never changed or removed, and
  `number` only grows.

## Concurrent edits

- Every page write takes an optional `If-Match: "<revision id>"` (the `ETag` of the page as the writer read it;
  `ctx.ifMatch` holds the id). When it is given and the page's current revision is another one, the write answers
  412 `precondition_failed` and changes nothing. Pass it to `store.savePageRevision` as `expected`, so that the
  check and the write are one step.
- Answers that return a page carry its `ETag`.

## Audit

- Every write records one audit entry with `audit.record(spaceId, actor, action, target)` from
  `src/services/audit.js` after it succeeded: `action` is `page.<verb>` (`page.saved`), `target` is
  `page:<slug>`. Refused requests record nothing.

## Errors

- Every error answer is `{ "error": { "code": "<code>", "message": "<text for people>" } }`, with `details` when the
  validator names the field. The codes and their status:

  | code | status |
  | --- | --- |
  | `invalid_input` | 400 |
  | `unauthenticated` | 401 |
  | `forbidden` | 403 |
  | `not_found` | 404 |
  | `conflict` | 409 |
  | `precondition_failed` | 412 |
  | `payload_too_large` | 413 |
  | `rate_limited` | 429 |
  | `internal` | 500 |

- Services and routes report errors with `throw fail(code, message)` from `src/errors.js`. **[lint]** No
  `throw new Error(...)`, `TypeError` or `RangeError` in `src/routes/` or `src/services/`.
- Unexpected errors are logged by `src/app.js` and answered 500 `internal` without details.

## Responses

- JSON with `content-type: application/json; charset=utf-8`.
- Pages and revisions are returned through `pageView()`, `revisionSummary()` and `revisionView()` in
  `src/services/pages.js`; store records are never returned as they are.
- An action on one resource, `POST <resource path>/<action>`, answers 200 with the view of the resource after the
  action, the same body (and `ETag`) that `GET <resource path>` gives.

## Logging

- **[lint]** Nothing in `src/` uses `console`: the logger is injected (`deps.logger`, `ctx.logger`).
- **[lint]** A log call is `logger.info|warn|error('<area>.<event>', { ...fields })` with the event name as a string
  literal of lower-case words, a dot and an event (`page.saved`).
- Page content may be confidential (payroll, incidents) and API keys are credentials: neither is logged. **[lint]**
  The fields of a log call do not mention `title`, `body`, `content`, `key`, `apiKey`, `token`, `secret` or
  `password` as a word.

## Time and randomness

- **[lint]** No `Date.now()`, no `new Date()` without an argument and no `Math.random` in `src/`. Time comes from
  `deps.clock.now()` (milliseconds); random values come from `node:crypto`.
