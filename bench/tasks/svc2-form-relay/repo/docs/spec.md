# form-relay: specification

Our customers run static websites (no server code of their own). Their contact forms post to this service, which
turns every submission into an e-mail to the customer's inbox. A form in a page looks like this:

```html
<form method="post" action="https://forms.relay.example/f/shop-contact">
  <input name="name"> <input name="email"> <input name="subject"> <textarea name="message"></textarea>
  <input name="_gotcha" style="display:none" tabindex="-1" autocomplete="off">
  <button>Send</button>
</form>
```

Sites that post with JavaScript (`fetch`) send the same fields as JSON and read a JSON answer.

## Running the service

`createServer(deps)` in `src/server.js` returns an `http.Server`; the caller decides when to listen. All state
and all outside effects go through `deps`:

| dependency | what it is |
| --- | --- |
| `forms` | A `Map` from form id to the form's settings `{ inbox, origins, subjectPrefix, thanksUrl }` (see below). |
| `mailer` | `mailer.send({ from, to, data })` sends one message and returns a promise (see below). |
| `clock` | `clock.now()` returns the current time in milliseconds since the epoch. Every time comes from it. |
| `ids` | `ids.next()` returns a new unique id, a string of letters and digits. |
| `logger` | `logger.info(message, fields)`, `logger.warn(...)`, `logger.error(...)`. Optional; silent by default. |
| `config` | `{ fromAddress, fromDomain }`: the relay's own address, for example `forms@relay.example`, and its domain `relay.example`. |

A form's settings: `inbox` is the customer's e-mail address that receives the submissions, `origins` is the list
of web origins whose pages may post to the form (for example `["https://shop.example", "https://www.shop.example"]`),
`subjectPrefix` is a short label such as `Shop`, and `thanksUrl` is the page a browser is sent to after a
successful submission.

### `mailer.send({ from, to, data })`

- `from` is the envelope sender (`MAIL FROM`), always `config.fromAddress`.
- `to` is the array of envelope recipients (`RCPT TO`).
- `data` is the complete message, header fields, an empty line and the body, as a string with CRLF line ends.

The promise resolves when the message has been accepted and rejects with an `Error` when it was not. The mailer
hands `data` as it is to our outgoing SMTP relay, which supports 8BITMIME but not SMTPUTF8.

### Network

The service runs behind exactly one reverse proxy. The proxy appends the address of the client that connected to
it to the `X-Forwarded-For` request header (creating the header when there is none). The client address of a
request is the address the proxy appended. Without an `X-Forwarded-For` header (a direct connection, as in tests)
the client address is the socket's remote address.

## Conventions

- Answers are JSON (`content-type: application/json`) except the 303 and 204 answers below.
- Errors are `{ "error": "<message>" }` with the status code given below.
- `GET /health` answers 200 `{ "ok": true }`. Any other path answers 404.

## `POST /f/:formId`

A submission. The steps below are taken in this order; the first that fails decides the answer.

1. **Form.** `:formId` names a form in `deps.forms`, otherwise 404.
2. **Origin.** When the request has an `Origin` header, it must be one of the form's `origins`, otherwise 403.
   Requests without `Origin` (server-to-server clients) are allowed.
3. **Body.** The `Content-Type` is `application/x-www-form-urlencoded` or `application/json` (parameters such as
   `charset=utf-8` may follow), otherwise 415. A JSON body must be an object; a body that does not parse, or a
   JSON body that is not an object, answers 400. Fields other than the ones below are ignored.
4. **Fields.** `name`, `email` and `subject` are trimmed (white space at both ends removed) before they are checked
   and used; `message` is used as typed. In JSON every field that is present must be a string.
   - `name`: required, 1 to 100 characters.
   - `email`: required, at most 254 characters, a valid e-mail address whose domain has at least one dot
     (`anna@example.com`; not `anna`, `anna@`, `@example.com` or `anna@localhost`).
   - `subject`: optional, at most 150 characters. Missing or empty means `New message`.
   - `message`: required, 1 to 10000 characters, and not only white space.

   When any field is invalid the answer is 400 `{ "error", "fields" }`, where `fields` is the array of the names of
   all invalid fields, for example `["email", "message"]`.
5. **Honeypot.** When the field `_gotcha` is present and not empty, the submission comes from a bot: the answer is
   exactly what a successful submission would get (with an id from `deps.ids`), and nothing is sent.
6. **Rate limit.** A client address may have at most 5 accepted submissions per form in any 10 minutes. When the
   same client address already has 5 accepted submissions to this form at times `t` with `now - t < 10 minutes`,
   the answer is 429 with a `Retry-After` header: the number of seconds, rounded up, until the oldest of them is 10
   minutes old. Only accepted submissions count (not refused, rejected or bot ones).
7. **Send.** The message (below) goes to `mailer.send` with `to: [form.inbox]`. When the mailer rejects, the
   answer is 502 and the submission does not count as accepted. The failure is logged with `logger.error`.

A submission is accepted when the mailer resolved. The answer then depends on the `Accept` request header: when it
contains `text/html` (a browser posting the form), 303 with `Location: <thanksUrl>`; otherwise 200
`{ "ok": true, "id": "<id>" }` where `id` is the id used in the message's `Message-ID`.

## `OPTIONS /f/:formId`

The CORS preflight of a `fetch` post. For an unknown form 404. When the `Origin` header is one of the form's
`origins`: 204 with `Access-Control-Allow-Origin: <that origin>`, `Access-Control-Allow-Methods: POST`,
`Access-Control-Allow-Headers: Content-Type` and `Access-Control-Max-Age: 600`. Otherwise 403.

Every answer to a request whose `Origin` is one of the form's `origins` carries
`Access-Control-Allow-Origin: <that origin>` and `Vary: Origin`, errors included. Other methods on `/f/:formId`
answer 405 with `Allow: POST, OPTIONS`.

## The message

One message per accepted submission, to the form's inbox. For the form `shop-contact` with inbox
`sales@shop.example` and prefix `Shop`, Anna's submission looks like this (lines end in CRLF):

```
From: "Anna Nowak via Forms" <forms@relay.example>
To: sales@shop.example
Reply-To: anna@example.com
Subject: [Shop] Question about delivery
Date: Mon, 02 Nov 2026 09:30:00 +0000
Message-ID: <k7p2x9q4m1@relay.example>
MIME-Version: 1.0
Content-Type: text/plain; charset=utf-8

Name: Anna Nowak
E-mail: anna@example.com

Hello, do you deliver to Gdańsk?
```

- `From`: the display name `<name> via Forms` and the address `config.fromAddress`.
- `To`: the form's `inbox`. `Reply-To`: the visitor's `email`, so that the customer can simply answer.
- `Subject`: `[<subjectPrefix>] <subject>`.
- `Date`: the clock's current time as an RFC 5322 date-time.
- `Message-ID`: `<<id>@<fromDomain>>`, with a new id from `deps.ids` for every message.
- The body is the line `Name: <name>`, the line `E-mail: <email>`, an empty line, and then the message.

The header fields may come in any order.
