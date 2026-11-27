# Conventions

These are the rules every change keeps. `npm run lint` (`scripts/lint.js`) checks the ones marked **[lint]**; CI runs
it together with `npm test` and does not merge a change that fails either. The lint reads the source with comments
removed; string contents are kept.

## Modules

- **[lint]** Every `.js` file in `src/`, `test/` and `scripts/` starts with `'use strict';` (after any leading
  comments).
- **[lint]** Only Node's built-in modules, with the `node:` prefix (`require('node:crypto')`), and relative paths may
  be required. `package.json` has no `dependencies`, `devDependencies`, `optionalDependencies` or
  `peerDependencies`.

## Layout

- `src/app.js` is the HTTP layer: it matches the route, authenticates, validates the input and turns errors into
  answers. Nothing else in the project deals with HTTP.
- `src/routes/<area>.js` declares the routes of one area. **[lint]** Each route module exports `routes`, an array,
  and is listed in `src/routes/index.js`.
- **[lint]** Route modules only declare routes and call services: the word `store` does not appear in them, they
  have no `req.` or `res.`, and they do not call `JSON.parse`.
- `src/services/<area>.js` holds the business rules and is the only place that uses the store.
- **[lint]** Every route module `src/routes/<area>.js` (other than `index.js`) has a test file
  `test/<area>.test.js`.

## The route table

A route is `{ method, path, auth, params?, query?, body?, handler }`. `handler(ctx)` gets
`ctx = { actor, input: { params, query, body }, services, clock, logger }` and resolves to `{ status?, body }`
(status 200 by default). The lint loads `src/routes/index.js` and checks the table:

- **[lint]** `method` is one of `GET`, `POST`, `PUT`, `PATCH`, `DELETE`; `path` starts with `/`; `handler` is a
  function; the same method and path appear only once.
- **[lint]** `auth` is `public` or one of the roles `resident`, `courier`, `kiosk`. A route that is not public
  answers 401 without a valid key and 403 to a key of another role.
- **[lint]** A route whose path has `:name` segments declares `params` with a rule for every name.
- **[lint]** Every `POST`, `PUT` and `PATCH` route declares `body`, also when it takes no fields (`body: {}`).

## Input

All input passes through the shared validator, `src/validate.js`, by way of the `params`, `query` and `body` schemas
of the route: handlers only see `ctx.input`. The validator refuses fields that the schema does not name, so a schema
lists exactly what a route accepts. An empty body counts as `{}`. Path parameters have a pattern in their rule.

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
- A parcel that belongs to another resident is answered exactly like an unknown parcel: 404 `not_found`.
- Unexpected errors are logged by `src/app.js` and answered 500 `internal` without details.

## Responses

- JSON with `content-type: application/json; charset=utf-8`.
- A parcel is always returned as its view, `parcelView()` in `src/services/parcels.js`: `id`, `residentId`,
  `lockerId`, `carrier`, `status`, `depositedAt`, `collectedAt`. Store records are never returned as they are.
- An action on one resource, `POST /<resources>/:id/<action>`, answers 200 with the view of the resource after the
  action, the same body that `GET /<resources>/:id` gives.

## Logging

- **[lint]** Nothing in `src/` uses `console`: the logger is injected (`deps.logger`, `ctx.logger`).
- **[lint]** A log call is `logger.info|warn|error('<area>.<event>', { ...fields })` with the event name as a string
  literal of lower-case words, a dot and an event (`parcel.deposited`, `kiosk.wrong_code`).
- Every request that changes state logs one `info` event whose fields hold the acting account's id as `actor` and
  the id of what changed (for a parcel, `parcelId`).
- Pickup codes, API keys and notification texts are never logged. **[lint]** The fields of a log call do not mention
  `code`, `pickupCode`, `key`, `apiKey`, `text`, `token`, `secret` or `password` as a word.

## Time and randomness

- **[lint]** No `Date.now()`, no `new Date()` without an argument and no `Math.random` in `src/`. Time comes from
  `deps.clock.now()` (milliseconds); random values come from `node:crypto`.

## Pickup codes

- A code is made by `generateCode()` in `src/services/codes.js` and stored only as `digestCode(parcelId, code)`;
  the kiosk compares with `codeMatches()`.
- A code reaches the resident only through the notifier. It never appears in an HTTP response, a log entry or the
  store.

## Limits

- Notifications cost money and can be used to pester people, so everything a resident does that sends a
  notification is limited to **3 per parcel per rolling hour**, with `limits.take('notify:<parcelId>', 3, 3600000)`
  from `src/services/limits.js` before anything is sent. Over the limit the answer is 429 `rate_limited` and nothing
  is sent or changed. Deposits by couriers are not limited.
- The kiosk locks a locker after five wrong codes within 15 minutes (docs/api.md).
