# webhooks: specification

Outbound webhooks for our invoicing product. A tenant (a customer company) registers the HTTPS addresses where its
systems want to hear about events, such as an invoice being paid. The application calls `emit`; the dispatcher
delivers the event to every subscribed endpoint as a signed POST in the Standard Webhooks format, retries while the
endpoint is down, and keeps a delivery log that the tenant can read.

## Running the service

`createService(deps)` in `src/service.js` returns `{ server, emit, runDue }`:

- `server` is an `http.Server` serving the API below; the caller decides when to listen.
- `emit(tenantId, type, data)` records an event (see Deliveries); it resolves once the deliveries are stored and
  rejects for an unknown event type.
- `runDue()` sends every due delivery; the host calls it once a second. It resolves when the outcome of every
  delivery it sent has been recorded.

All state and all outside effects go through `deps`:

| dependency | what it is |
| --- | --- |
| `store` | `createStore()` from `src/store.js` (see below). All endpoint and delivery data lives there. |
| `apiKeys` | `createApiKeys()` from `src/api-keys.js`. `apiKeys.userFor(key)` returns `{ userId, tenantId }` for a valid API key, or `null`. |
| `clock` | `clock.now()` returns the current time in milliseconds since the epoch. Every time comes from it. |
| `sendRequest` | `sendRequest(url, options)` makes an outbound HTTP request (see below). |
| `resolve` | `resolve(hostname)` looks a host name up in DNS (see below). |
| `logger` | `logger.info(message, fields)`, `logger.warn(...)`, `logger.error(...)`. Optional; silent by default. |

### `store`

Behaves like the database client used in production. It holds records (plain objects with a string `id`); every
method is asynchronous and returns copies, so a record read from the store is a snapshot, not a live object.

- `get(id)` resolves to the record or `null`.
- `put(record)` stores the record under `record.id`, replacing any record with that id.
- `list(filter)` resolves to every record whose fields equal (`===`) those of `filter` (`list({ kind: 'x' })`),
  in the order the records were first stored. `list()` gives all.
- `remove(id)` resolves to `true` when a record was removed, `false` when there was none.
- `updateIf(id, expected, changes)` is a compare-and-set: when the record exists and each field of `expected`
  equals (`===`) the record's, it sets the fields of `changes` in one step and resolves to the updated record;
  otherwise it changes nothing and resolves to `null`.

### `sendRequest(url, options)`

`options` holds `method`, `headers` (an object) and `body` (a string or a `Buffer`), and optionally:

- `timeoutMs`: reject when the response has not been received completely within this many milliseconds. Without
  it the sender waits for as long as the remote server keeps the connection open.
- `maxBytes`: stop reading the response body after this many bytes; `body` then holds only those bytes. Without
  it the whole body is read, however large it is.
- `redirect`: `'follow'` (the default) follows redirects inside the sender and resolves to the final response;
  `'manual'` resolves to a 3xx response as it is, with its `location` header.

It resolves to `{ status, headers, body }` (headers with lower-case names, body a `Buffer`) and rejects on network
errors. It connects to one of the addresses that `resolve` returns for the URL's host name.

### `resolve(hostname)`

Resolves to an array of the IP addresses of a host name, as text (`93.184.216.34`, `2606:2800:220:1::248`). An IP
address resolves to itself. Rejects when the name does not exist.

## Conventions

- Requests and responses are JSON. Errors are `{ "error": "<message>" }` with the status code given below.
- A body that is missing, larger than 16 KiB, not valid JSON or not a JSON object is answered with 400.
- Authentication: `Authorization: Bearer <api key>`. Every route except `GET /health` answers 401 when the header
  is missing or the key is unknown. A signed-in user works on the endpoints of their own tenant; every user of a
  tenant sees the same endpoints. An endpoint id that does not exist or belongs to another tenant is answered
  with 404.
- Times in responses and payloads are ISO 8601 strings taken from the clock.

## Endpoints

An endpoint has an `id` (chosen by the service), a `url`, `events`, a `description`, `enabled`, a signing secret and
`createdAt`.

- `url`: an absolute `https` URL of at most 2048 characters, kept in the form the WHATWG URL parser serializes it.
- `events`: a non-empty array of the event types the endpoint wants, taken from `invoice.paid`, `invoice.voided`,
  `customer.created` and `customer.deleted`; or `["*"]` for all of them.
- `description`: a string of at most 500 characters; `""` when not given.
- The secret is `whsec_` followed by the base64 encoding of 32 random bytes.

### Routes

- `POST /endpoints` with body `{ "url", "events", "description" }` (`description` optional): 201 `{ "id", "url",
  "events", "description", "enabled": true, "secret", "createdAt" }`; 400 when `url` or `events` is missing or a
  field does not follow the rules above.
- `GET /endpoints`: 200 `{ "endpoints": [...] }` with the endpoints of the caller's tenant.
- `GET /endpoints/:id`: 200 with the endpoint.
- `PATCH /endpoints/:id` with any of `url`, `events`, `description` and `enabled` (a boolean): 200 with the updated
  endpoint; 400 when a field does not follow the rules, and then nothing changes. An endpoint with `enabled: false`
  gets no new deliveries; its pending deliveries stay pending and are not sent while it is disabled, and once it
  is enabled again they are sent when they are due.
- `DELETE /endpoints/:id`: 204 without a body. The endpoint and its deliveries are deleted; pending ones are
  never sent.
- `POST /endpoints/:id/rotate-secret`, no body: 200 `{ "secret" }`, a new secret in the same format that replaces
  the old one for every request sent from then on, retries of older deliveries included.

## Deliveries

`emit(tenantId, type, data)` creates one delivery for each enabled endpoint of that tenant whose `events` include
`type` or are `["*"]`. `data` is any JSON value. A delivery has an `id` (chosen by the service), the event `type`, a
`createdAt` (when it was emitted), a `state` (`pending`, `delivered` or `failed`) and its attempts. A new delivery is
pending and due at once.

`runDue()` sends every pending delivery that is due as one request to its endpoint's `url`: method `POST`, and as
body the JSON text of `{ "id", "type", "createdAt", "data" }` where `id` is the delivery id, the same on every
attempt. The headers follow Standard Webhooks:

- `content-type: application/json`
- `webhook-id`: the delivery id.
- `webhook-timestamp`: the time of the attempt in whole seconds since the epoch.
- `webhook-signature`: `v1,` followed by the base64 HMAC-SHA256 of `<webhook-id>.<webhook-timestamp>.<body>`,
  keyed with the bytes that the base64 part of the endpoint's secret (after `whsec_`) decodes to.

An answer with a 2xx status makes the delivery `delivered`. Any other status, or a request that rejects, is a failed
attempt. After the first failed attempt the delivery is due again 1 minute later, after the second 5 minutes later,
then 30 minutes, 2 hours and 8 hours, each counted from the attempt that failed. When the sixth attempt fails, the
delivery is `failed` and is not sent again on its own.

An attempt is recorded as `{ "at", "status", "excerpt" }`: when it was made, the HTTP status (`null` when there was
no answer) and the first 200 bytes of the response body as UTF-8 text (`""` when there was no answer).

### Routes

- `GET /endpoints/:id/deliveries`: 200 `{ "deliveries": [ { "id", "type", "state", "createdAt", "attempts": [...] }
  ] }`, the endpoint's deliveries newest first, each with its attempts in the order they were made.
- `POST /endpoints/:id/deliveries/:deliveryId/retry`, no body: 202 `{ "id", "state": "pending" }`, and the delivery
  is pending and due now, whatever its state. The schedule above goes on from the number of attempts made: a
  failed delivery gets one more attempt, and is failed again when that one fails too. 404 when the endpoint has no
  delivery with this id.

## `GET /health`

200 `{ "ok": true }`, without authentication.
