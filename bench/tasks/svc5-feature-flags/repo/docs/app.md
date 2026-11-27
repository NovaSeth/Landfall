# The app (`src/app.js`)

`createApp({ auth, logger })` returns `{ route, server }`. Modules register routes; `server` is the `http.Server`.

`app.route(method, pattern, handler)`: `pattern` is a path such as `/projects/:project/flags/:key`. A `:name` segment matches
one path segment, and its percent-decoded value is `ctx.params.name` (always a string). Routes are tried in the
order they were registered.

`handler(ctx)` is an async function. `ctx` has:

- `method`, `path`, `headers` (lower-case names), `query` (a `URLSearchParams`), `params`;
- `user`: `auth.identify(token)` for `Authorization: Bearer <token>`, or `null` when the header is missing or the
  token unknown. The app does not refuse anything itself; routes decide.
- `body`: for POST, PUT and PATCH, the parsed JSON body, or `undefined` when the body is empty or not valid JSON.
  Bodies over 64 KiB are answered 413 `{ "error": "TOO_LARGE" }` before the handler runs.

The handler resolves to `{ status, body }`. `body` is sent as JSON (`content-type: application/json;
charset=utf-8`); without a body, or with status 204, nothing is sent. Every answer has `cache-control: no-store`.

A path that no route matches answers 404 `{ "error": "NOT_FOUND" }`. A path that matches only with another method
answers 405 `{ "error": "METHOD_NOT_ALLOWED" }`. When a handler throws or rejects, the app logs the error and
answers 500 `{ "error": "INTERNAL" }`.
