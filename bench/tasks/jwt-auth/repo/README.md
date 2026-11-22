# partner-api

Small HTTP API for our partners. Users sign in through the company single sign-on, which hands them a
JSON Web Token; the API reads it from the `Authorization: Bearer <token>` header.

- `src/config.js` - `loadConfig(env)` builds the configuration from environment variables
  (`SSO_SECRET` is the secret shared with the single sign-on, `PORT` the port to listen on).
- `src/auth.js` - `authenticate(authorizationHeader, { config, now })` and the `AuthError` class.
- `src/server.js` - `createServer({ config, now })` returns an `http.Server`; the caller decides when to listen.
  `now` returns the current time in seconds since the epoch and defaults to the system clock.

## Errors

`authenticate` throws `AuthError` for every request it does not accept; the server answers those with 401.
Any other exception is treated as a bug in the API and answered with 500.

## Tests

`npm test` runs the tests (Node's built-in runner, no dependencies).
