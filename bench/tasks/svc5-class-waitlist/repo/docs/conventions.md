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

- `src/app.js` is the HTTP layer: it matches the route, authenticates, validates the input and turns errors into
  answers. Nothing else deals with HTTP.
- `src/routes/<area>.js` declares the routes of one area. **[lint]** Each route module exports `routes`, an array,
  and is listed in `src/routes/index.js`. Validator rules shared by route modules live in `src/schemas.js`.
- **[lint]** Route modules only declare routes and call services: the word `store` does not appear in them, they
  have no `req.` or `res.`, and they do not call `JSON.parse`.
- `src/services/<area>.js` holds the business rules and is the only place that uses the store.
- **[lint]** Every route module `src/routes/<area>.js` (other than `index.js`) has a test file
  `test/<area>.test.js`.

## The route table

A route is `{ method, path, auth, params?, query?, body?, handler }`. `handler(ctx)` gets
`ctx = { actor, input: { params, query, body }, services, clock, logger }` and resolves to `{ status?, body }`
(status 200 by default; a handler that answers 204 returns no body). The lint loads `src/routes/index.js` and checks
the table:

- **[lint]** `method` is one of `GET`, `POST`, `PUT`, `PATCH`, `DELETE`; `path` starts with `/`; `handler` is a
  function; the same method and path appear only once.
- **[lint]** `auth` is `public` or one of the roles `member`, `instructor`. A route that is not public answers 401
  without a valid key and 403 to a key of the other role.
- **[lint]** A route whose path has `:name` segments declares `params` with a rule for every name.
- **[lint]** Every `POST`, `PUT` and `PATCH` route declares `body`, also when it takes no fields (`body: {}`).

## Input

All input passes through the shared validator, `src/validate.js`, by way of the `params`, `query` and `body` schemas
of the route: handlers only see `ctx.input`. The validator refuses fields the schema does not name. An empty body
counts as `{}`.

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
  | `payload_too_large` | 413 |
  | `rate_limited` | 429 |
  | `internal` | 500 |

- Services and routes report errors with `throw fail(code, message)` from `src/errors.js`. **[lint]** No
  `throw new Error(...)`, `TypeError` or `RangeError` in `src/routes/` or `src/services/`.
- Unexpected errors are logged by `src/app.js` and answered 500 `internal` without details.

## Time

- **[lint]** No `Date.now()`, no `new Date()` without an argument and no `Math.random` in `src/`. Time comes from
  `deps.clock.now()` (milliseconds); random values come from `node:crypto`.
- What a member does to a class closes when the class starts, by the clock: from `startsAt` on, the answer is 409
  `conflict`.

## Concurrency

- The service runs as several processes behind a load balancer, all on one database. Each store method is one step
  (one statement in production); between two calls other requests run. A rule that depends on the current state
  (capacity, who is first) is checked in the same step that changes the state, as `store.book` does; add a store
  method when you need another such step.

## Personal data

- Members' names and e-mail addresses are personal data. A member's answers never name another member: no ids, no
  names, no e-mail addresses of anyone else, only counts. Instructors see the roster of their own classes.
- E-mails go through the injected notifier, `notifier.send(email, subject, text)`, using the address from
  `store.getMember`.
- **[lint]** Log member ids, never contact details: the fields of a log call do not mention `email` (and, as for
  every credential, `key`, `apiKey`, `token`, `secret` or `password`) as a word.

## Responses

- JSON with `content-type: application/json; charset=utf-8`. Store records are never returned as they are; classes
  are shown through `classSummary()` in `src/services/bookings.js`, plus fields about the calling member.

## Logging

- **[lint]** Nothing in `src/` uses `console`: the logger is injected (`deps.logger`, `ctx.logger`).
- **[lint]** A log call is `logger.info|warn|error('<area>.<event>', { ...fields })` with the event name as a string
  literal of lower-case words, a dot and an event (`booking.created`).
- Every request that changes state logs one `info` event with the acting member as `actor` and the `classId`.
