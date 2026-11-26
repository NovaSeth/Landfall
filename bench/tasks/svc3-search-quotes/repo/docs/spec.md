# crm-contacts: specification

The contacts part of our CRM. Every customer company has an account; the people working in an account keep their
business contacts there, search them, filter them by company, get company-name suggestions while typing and export
them as CSV. An account sees only its own contacts: accounts are separate customers, and one must never see another's
contacts or learn anything about them.

## Running the service

`createServer(deps)` in `src/server.js` returns an `http.Server`; the caller decides when to listen. All state and
all outside effects go through `deps`:

| dependency | what it is |
| --- | --- |
| `store` | `createStore()` from `src/store.js`, the document store (`docs/store.md`). Contacts live in the collection `contacts`. |
| `apiKeys` | `createApiKeys()` from `src/api-keys.js`. `apiKeys.accountFor(key)` returns the account id (a string) of an API key, or `null`. |
| `clock` | `clock.now()` returns the current time in milliseconds since the epoch. |
| `logger` | `logger.info(message, fields)`, `logger.warn(...)`, `logger.error(...)`. Optional; silent by default. |

## Conventions

- Requests and responses are JSON (`content-type: application/json`), except the CSV export. Errors are
  `{ "error": "<message>" }`.
- On a route that takes a body, a body that is missing, larger than 16 KiB or not valid JSON is answered with 400.
- Every route but `/health` needs `Authorization: Bearer <api key>` and answers 401 without a known key. The account
  of the key is the account the request works in.
- Text is compared as it is written: names and companies may hold any characters, including apostrophes, quotes,
  backslashes, `%`, `&` and letters outside A-Z (`O'Brien`, `Ben & Jerry's`, `"Kowalski" Sp. z o.o.`, `Łódź`).

## Contacts

A contact is `{ id, name, company, email, createdAt }`: `name` 1 to 200 characters, `company` 0 to 200 characters
(empty when not given), `email` 0 to 254 characters (empty when not given), `createdAt` ISO 8601 from the clock.

### `POST /contacts`

Body `{ "name", "company", "email" }`; `company` and `email` are optional.

- 201 with the contact.
- 400 when a field is not a string or is too long, or `name` is empty.
- 409 `{ "error": "this contact exists" }` when the account already has a contact with exactly the same name and
  company.

### `GET /contacts?q=<text>&company=<text>`

- 200 `{ "contacts": [ ... ] }`: the account's contacts, oldest first. `q` (optional) keeps the contacts whose name
  or email contains it, case-insensitively. `company` (optional) keeps the contacts whose company is exactly that
  text. With both, a contact must match both.
- 400 when `q` or `company` is longer than 200 characters.

### `GET /contacts/:id`

- 200 with the contact; 404 when the account has no contact with this id.

### `GET /companies?prefix=<text>`

Suggestions for the company field while typing.

- 200 `{ "companies": [ ... ] }`: the distinct company names of the account's contacts that start with `prefix`
  (case-insensitively), sorted, at most 20. An empty or missing prefix gives all of them (at most 20). Empty
  company names are left out.
- 400 when `prefix` is longer than 200 characters.

### `GET /export.csv?q=<text>&company=<text>`

The contacts `GET /contacts` would return for the same parameters, as CSV (`text/csv; charset=utf-8`): a header line
`name,company,email`, then one line per contact, lines ending in CRLF. A field that holds a comma, a double quote, a
CR or an LF is written in double quotes, with every double quote in it doubled (RFC 4180).

- 400 when `q` or `company` is longer than 200 characters.

### `GET /health`

- 200 `{ "ok": true }`.
