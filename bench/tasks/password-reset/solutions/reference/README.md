# accounts

User accounts for the web app: registration and password login.

- `src/accounts.js` - `createAccounts({ store, mailer, clock })` returns `{ register, login, requestReset, confirmReset }`. Errors meant for the user are `AccountError`.
  - `requestReset(email)` mails `https://app.example.test/reset?token=<token>` to the account holder. It resolves to `undefined` for any address and mails nothing to an unknown one. The token carries 256 random bits, works once, expires after one hour and is replaced by a newer request; the store keeps only its SHA-256 digest.
  - `confirmReset(token, newPassword)` sets the new password, or rejects with an `AccountError` for a wrong, used or expired token or a password that is too short (the token stays usable in that last case).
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
