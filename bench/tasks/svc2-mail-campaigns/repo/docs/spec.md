# campaign-mailer: specification

Newsletters for our customers. A team uploads a list of recipients, writes a campaign (a subject and a plain-text
body with placeholders such as `{{name}}`), looks at a preview for one recipient and sends it: the service makes one
e-mail per subscribed recipient and hands it to the company mail relay. Every message carries a link with which the
recipient can unsubscribe from the list.

## Running the service

`createServer(deps)` in `src/server.js` returns an `http.Server`; the caller decides when to listen. All state and all
outside effects go through `deps`:

| dependency | what it is |
| --- | --- |
| `store` | `createStore()` from `src/store.js` (see below). All data lives there. |
| `apiKeys` | `createApiKeys()` from `src/api-keys.js`. `apiKeys.teamFor(key)` returns the team id (a string) that owns an API key, or `null`. |
| `clock` | `clock.now()` returns the current time in milliseconds since the epoch. |
| `ids` | `ids.next()` returns a new unique id (a string) for a list or a campaign. In production these are the database's sequence numbers. |
| `smtp` | The company mail relay (see below). |
| `logger` | `logger.info(message, fields)`, `logger.warn(...)`, `logger.error(...)`. Optional; silent by default. |
| `config` | `{ baseUrl, fromAddress, fromName }`: the public origin of the service (for example `https://news.acme.example`, no trailing slash), the sender's address and the sender's display name. |

### `store`

Behaves like the database client used in production: every method is asynchronous and returns copies. Records live
in named tables; each record has a string `id`, unique within its table.

- `insert(table, record)` adds a record and resolves to `true`, or to `false` when the table already has that `id`.
- `get(table, id)` resolves to the record or `null`.
- `find(table, where)` resolves to an array of the records whose fields equal every field of `where`.
- `update(table, id, changes, expected)` sets the fields in `changes` and resolves to the updated record. When
  `expected` is given, the update happens only if every field of `expected` currently has that value; otherwise it
  resolves to `null`, as it does when there is no such record.
- `increment(table, id, field, by = 1)` adds `by` to a numeric field in one step and resolves to the new value, or `null`.
- `remove(table, id)` resolves to `true` when a record was removed, `false` when there was none.

### `smtp`

`smtp.send({ from, to, data })` hands one message to the relay: `from` is the envelope sender, `to` an array of
envelope recipient addresses, and `data` the complete message (header and body) as a string in the Internet Message
Format, RFC 5322. It resolves when the relay has accepted the message and rejects with an error when the relay
refuses it. The relay announces the SMTP extensions `8BITMIME`, `PIPELINING` and `SIZE 26214400`, and no others.

## Conventions

- Requests and responses are JSON (`content-type: application/json`), except the HTML pages.
- Errors are `{ "error": "<message>" }` with the status code given below.
- On a route that takes a body, a body that is missing, larger than 5 MiB or not valid JSON is answered with 400.
- Authentication: `Authorization: Bearer <api key>`. A route marked *signed in* answers 401 when the header is
  missing or the key is unknown. Lists and campaigns belong to the team whose key created them. For any other team
  they do not exist: 404, the same as for an id that was never used.

## Lists

`POST /lists` (signed in). Body `{ "name" }`, a string of 1 to 100 characters. 201 `{ "id", "name", "count": 0 }`;
400 when `name` is missing or invalid.

`PUT /lists/:id/recipients` (signed in). The body is a JSON array that replaces the recipients of the list. Each
element is an object `{ "email", "name", "fields" }`:
- `email`: the recipient's address (see below).
- `name`: a string of 1 to 200 characters.
- `fields`: optional; an object of at most 20 entries whose keys are 1 to 40 letters, digits or `_`, and whose
  values are strings of at most 1000 characters.

Other properties are ignored. The array has at most 10,000 elements, and an address may appear only once (addresses
are compared without regard to case).

- 200 `{ "count" }`, the number of recipients now on the list.
- 400 when the body is not such an array: an invalid address, a missing name, a field that is not a string, too
  many elements, a repeated address. The list then stays as it was.
- 404 when there is no such list.

**Addresses.** An address is `local@domain`, at most 254 characters long. The local part has 1 to 64 characters:
letters, digits and ``!#$%&'*+/=?^_`{|}~-``, with single dots between them (never at the start or the end, never two
in a row). The domain has two or more labels separated by dots; a label is 1 to 63 letters, digits and hyphens and
does not start or end with a hyphen.

## Campaigns

A campaign has an `id`, a `listId`, a `subject`, a `body`, a `status` (`draft`, `sending` or `sent`) and two
counters, `sent` and `failed`. Its JSON form is `{ "id", "listId", "subject", "body", "status", "sent", "failed" }`.

**Templates.** `subject` and `body` are templates. For each recipient, these placeholders are replaced:

| placeholder | replaced with |
| --- | --- |
| `{{name}}` | the recipient's name |
| `{{email}}` | the recipient's address |
| `{{fields.<key>}}` | the recipient's field `<key>`; empty when the recipient has no such field |
| `{{unsubscribeUrl}}` | the recipient's unsubscribe URL (see Unsubscribing) |

Placeholders are written exactly like this, without spaces. Any other text between `{{` and the next `}}` is an
unknown placeholder. When the body has no `{{unsubscribeUrl}}`, the rendered body gets an empty line and then the line
`Unsubscribe: <url>` appended, with the recipient's unsubscribe URL in place of `<url>`.

`POST /campaigns` (signed in). Body `{ "listId", "subject", "body" }`.
- 201 with the campaign, in status `draft` with both counters at 0.
- 400 when `subject` is not a string of 1 to 200 characters on one line, `body` is not a string of 1 to 100,000
  characters, or either of them has an unknown placeholder.
- 404 when `listId` names no list.

`GET /campaigns/:id` (signed in): 200 with the campaign.

`GET /campaigns/:id/preview?email=<address>` (signed in): 200 `content-type: text/html; charset=utf-8`, a page that
shows the subject and the body as the recipient with this address would get them. 404 when the address is not on the
campaign's list.

`POST /campaigns/:id/send` (signed in), no body:
- 202 with the campaign in status `sending`; the service goes on sending after it has answered.
- 409 when the campaign is not a draft (it is being sent, or it was sent).

Sending makes one message for every recipient on the list who has not unsubscribed, and hands it to `smtp.send` with
`from` set to `config.fromAddress` and `to` set to `[<the recipient's address>]`. A message the relay accepts adds one
to `sent`; one it refuses adds one to `failed`, and the service goes on with the next recipient. When every recipient
has been handled, the status becomes `sent`.

**Messages.** Each message has these header fields, and its body is the rendered body:
- `From`: `config.fromName` and `config.fromAddress`, as `Name <address>`.
- `To`: the recipient's name and address, the same way.
- `Subject`: the rendered subject.
- `Date`: the time from the clock when the message was made.
- `Message-ID`: different for every message.
- `MIME-Version: 1.0` and `Content-Type: text/plain; charset=utf-8`.
- `List-Unsubscribe`: the recipient's unsubscribe URL in angle brackets.

## Unsubscribing

Each recipient of a list has an unsubscribe URL, `<baseUrl>/u/<token>`, where the token is made of letters, digits,
`-` and `_`. It is the same in every campaign to that list and keeps working after the recipients are replaced.

`GET /u/:token` (public): 200 `text/html`, a page that asks the recipient to confirm, with a button that sends `POST`
to the same URL. 404 for an unknown token.

`POST /u/:token` (public): unsubscribes the recipient from that list and answers 200 `text/html` saying so (also when
the address was already unsubscribed). 404 for an unknown token. No further campaign to that list is sent to an
unsubscribed address, also when the recipients are replaced and the address is on the list again. Other lists are
not affected.

`GET /health` (public): 200 `{ "ok": true }`.
