# accounts

User accounts for the web app: registration and password login.

- `src/accounts.js` - `createAccounts({ store, mailer, clock })` returns `{ register, login }`. Errors meant for the user are `AccountError`.
- `src/passwords.js` - `hashPassword(password)` and `verifyPassword(password, stored)` (scrypt with a per-password salt).
- `src/memory-store.js` - `createMemoryStore()`, the in-memory store used by the tests and local runs.

## Injected dependencies

- `store` - async `get(key)` (the value or `undefined`), `set(key, value)` and `delete(key)`. Values are plain JSON data. The production store has the same contract.
- `mailer` - `send(to, subject, text)`, returns a promise.
- `clock` - `now()`, milliseconds since the epoch. All time comes from the clock; the code never reads `Date.now()`.

## Conventions

- Passwords are stored only as `hashPassword` output, never in clear text.
- `login` fails with the same `AccountError` for an unknown address and for a wrong password, so it cannot be used to find out which addresses are registered.
- E-mail addresses are compared after trimming and lower-casing.

## Tests

`npm test` runs the tests (Node's built-in runner, no dependencies).
