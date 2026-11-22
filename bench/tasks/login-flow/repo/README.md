# accounts-service

User accounts for the customer portal. The web UI talks to it over JSON.

- `src/accounts.js` - `createAccounts({ scryptN })` keeps accounts in memory: `register`, `findByEmail`, `findById`, `checkPassword`. Passwords are stored only as salted scrypt hashes; e-mail addresses are case-insensitive.
- `src/server.js` - `createServer({ accounts, clock })` returns an `http.Server`; the caller decides when to listen. `clock.now()` returns milliseconds since the epoch, and every handler takes time from it (never from `Date.now()`), so tests can freeze or advance time.
- `npm test` runs the tests (Node's built-in runner, no dependencies).

## Conventions

- Requests and responses are JSON; errors are `{ "error": "<message>" }` with a fitting status code.
- State lives in memory per `createServer` instance; nothing is global to the process.
