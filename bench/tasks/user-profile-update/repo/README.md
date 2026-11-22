# invoicing-api

Small multi-tenant HTTP API of an invoicing product. Every user belongs to one tenant (a customer company).

- `src/server.js` - `createServer({ store })` returns an `http.Server`; the caller decides when to listen.
- `src/store.js` - `createStore({ users, sessions, invoices })`, the in-memory data store. The server never creates one itself.
- `src/session.js` - resolves the caller from `Authorization: Bearer <token>`. Every endpoint except `/health` needs a session (401 without one).
- `src/users.js` - the user record and helpers: `publicView(user)` is what the API may show of a user, `isEmail(value)` is the e-mail address rule.

## User record

`{ id, tenantId, role, email, displayName, locale, passwordHash, emailVerified }`, where `role` is `"member"` or `"admin"`
and `locale` is a language tag such as `pl-PL`.

## Endpoints

- `GET /health` - `{ ok: true }`.
- `GET /invoices` - `{ invoices: [...] }`, the invoices of the caller's tenant.
- `GET /users/:id` - the public view of a user of the caller's tenant; 404 for anyone else.

## Tests

`npm test` runs the tests (Node's built-in runner, no dependencies).
