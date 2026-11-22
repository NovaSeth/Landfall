# help-desk search: specification

The help desk serves several companies (tenants) at once. Customers of a company open support tickets; the
company's agents answer them. This service stores the tickets and lets everyone search them: results come with
highlighted snippets, counts by status and tag, and term suggestions for the search box.

## Running the service

`createServer(deps)` in `src/server.js` returns an `http.Server`; the caller decides when to listen. All state and
all outside effects go through `deps`:

| dependency | what it is |
| --- | --- |
| `store` | The ticket store, `createStore()` from `src/store.js`. All ticket data lives there. |
| `apiKeys` | `createApiKeys()` from `src/api-keys.js`. `apiKeys.whoFor(key)` returns `{ userId, tenantId, role }` for an API key, where `role` is `'agent'` or `'customer'`, or `null` for an unknown key. |
| `clock` | `clock.now()` returns the current time in milliseconds since the epoch. Every timestamp comes from it. |
| `ids` | `ids.next()` returns a new ticket id (a string that was never returned before). |
| `logger` | `logger.info(message, fields)`, `logger.warn(...)`, `logger.error(...)`. Optional; silent by default. |

The store behaves like the database client used in production: every method is asynchronous and returns copies.
`insert(ticket)` resolves to `true`, or `false` when a ticket with that `id` exists; `get(id)` to the ticket or
`null`; `update(id, changes)` to the updated ticket or `null`; `remove(id)` to `true` or `false`; `list()` to every
ticket of every tenant.

## Conventions

- Requests and responses are JSON (`content-type: application/json`). Errors are `{ "error": "<message>" }`.
- Every route except `/health` needs `Authorization: Bearer <api key>` and answers 401 when the header is missing
  or the key is unknown.
- A body that is missing, larger than 64 KiB, not valid JSON or not a JSON object is answered with 400, and so is
  any value outside the rules below.
- Customers may read only the tickets they wrote. Agents may read every ticket of their own tenant. A ticket the
  caller may not read is answered with 404, as if it did not exist.

## Tickets

A ticket is `{ id, tenantId, authorId, subject, body, internalNote, status, priority, tags, assignee, createdAt,
updatedAt }`.

- `subject`: 1 to 200 characters, not only whitespace. `body`: a string of at most 20000 characters (may be empty).
- `internalNote`: a remark for the agents, at most 5000 characters; `""` on a new ticket.
- `status`: `open`, `pending`, `solved` or `closed`; a new ticket is `open`.
- `priority`: `low`, `normal`, `high` or `urgent`; `normal` when not given.
- `tags`: an array of at most 10 tags; a tag is 1 to 40 characters from `A-Z`, `a-z`, `0-9`, `-` and `_`, and tags
  are case-sensitive. A tag given twice is kept once. `[]` when not given.
- `assignee`: the user id of the agent who handles the ticket (1 to 64 characters), or `null`; `null` on a new ticket.
- `createdAt`, `updatedAt`: ISO 8601 timestamps from the clock. Every change sets `updatedAt`.

Agents see tickets with every field. Customers see them without `internalNote`.

### `POST /tickets`

Body `{ "subject", "body", "priority", "tags" }`; `priority` and `tags` are optional. Agents and customers may
create tickets. The ticket belongs to the caller's tenant, and its author is the caller.

- 201 with the ticket as the caller sees it.

### `GET /tickets/:id`

- 200 with the ticket as the caller sees it; 404 when there is none the caller may read.

### `PATCH /tickets/:id`

Body: one or more of the fields below. Agents may change `status`, `priority`, `tags`, `assignee` and
`internalNote`; the author of a ticket may change `subject` and `body`.

- 200 with the updated ticket as the caller sees it.
- 403 when the body names a field the caller may not change; nothing is changed then.
- 404 when there is no ticket the caller may read.

### `DELETE /tickets/:id`

Agents only. 204 without a body; 403 for a customer; 404 when there is no ticket the caller may read.

## Search

Search finds tickets by the words of their subject, body and internal note. Changes are visible to the next
request.

**Terms.** A term is a maximal run of Unicode letters, marks and numbers (general categories L, M and N). Every
other character separates terms. Terms match case-insensitively.

**Queries.** A query is read from left to right as a sequence of elements, separated by whitespace:

- `"words in quotes"` is a phrase: its terms must appear one after another, in this order, in the subject, the
  body or the internal note. A quote without its partner runs to the end of the query.
- `status:<value>`, `priority:<value>`, `tag:<value>` and `assignee:<value>` (field name in lower case, value up to
  the next whitespace and not empty) are filters: the field must be exactly the value (for `tag:`, one of the tags).
- Anything else, up to the next whitespace or quote, is a word. A word stands for the terms it contains, and every
  one of them must occur in the ticket. Inside a word, `*` counts as part of a term and matches any run of letters,
  marks and numbers, including none: `inv*ce` matches `invoice`, `*port` matches `report` and `port`, `*` matches
  any term. A word without terms is ignored.

A `-` directly in front of an element excludes the tickets that match the element (`-refund`, `-"gift card"`,
`-status:closed`). A ticket matches a query when it matches every element without `-` and none of the elements
with `-`. A query without any element that has no `-` matches nothing.

**Score.** For each word term and each phrase of the query without `-`, count its occurrences: each one in the
subject counts 2, each one in the body or the internal note counts 1. The score is the sum. Results are ordered by
score, highest first; equal scores put the more recently updated ticket first.

### `GET /search?q=<query>&page=<n>&size=<n>`

`q` is required, 1 to 500 characters. `page` is an integer from 1 (default 1); `size` an integer from 1 to 50
(default 20). Anything else answers 400. The answer is 200 with:

```json
{
  "total": 23,
  "page": 1,
  "size": 20,
  "hits": [{ "id": "…", "subject": "…", "snippet": "…", "score": 5 }],
  "facets": { "status": { "open": 20, "solved": 3 }, "tags": { "billing": 12, "vip": 2 } }
}
```

- `total` is the number of matching tickets; `hits` is the requested page of them.
- `facets` counts the matching tickets (all of them, not only this page) by status and by tag. A value that no
  matching ticket has is not listed.
- `snippet` is a piece of the ticket's body as an HTML fragment, for the result list. When the body is at most
  160 characters long the piece is the whole body; otherwise it is at most 160 consecutive characters of the body
  that include the first occurrence in the body of a matched term (or the start of the body when there is none).
  No ellipsis is added. In the piece, every term that matches a word term or a phrase term of the query without
  `-` is wrapped in `<mark>` and `</mark>`, for example `Your <mark>invoice</mark> is attached`.

### `GET /search/suggest?prefix=<text>`

For the search box. `prefix` is required, 1 to 50 characters (400 otherwise). The answer is 200
`{ "suggestions": ["invoice", "invite"] }`: up to 10 terms of the tickets' subjects, bodies and internal notes that
start with the prefix (case-insensitively), in lower case, the term found in the most tickets first; equal counts in
code point order.

### `GET /health`

Without authentication: 200 `{ "ok": true }`.
