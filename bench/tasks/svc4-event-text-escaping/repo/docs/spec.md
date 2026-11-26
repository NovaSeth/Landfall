# meetups: specification

The events board of our community group. Organisers publish events (a talk, a board games night, a walk); anyone
can read them, find them, subscribe to the calendar feed and say they are coming. People who said they are coming
get a confirmation mail, and the organiser can send them a reminder before the event.

## Running the service

`createServer(deps)` in `src/server.js` returns an `http.Server`; the caller decides when to listen. All state and
all outside effects go through `deps`:

| dependency | what it is |
| --- | --- |
| `store` | `createStore()` from `src/store.js`: events and RSVPs. Asynchronous, returns copies. |
| `organisers` | `createOrganisers()` from `src/organisers.js`. `organisers.whoIs(key)` returns `{ id, name }` for an organiser's API key, or `null`. |
| `mailer` | `mailer.send({ to, subject, text, html })` sends one mail and returns a promise. |
| `clock` | `clock.now()` returns the current time in milliseconds since the epoch. |
| `logger` | `logger.info/warn/error(message, fields)`. Optional; silent by default. |
| `config` | `{ baseUrl, groupName }`: the public origin of the board (for example `https://meet.example.org`, no trailing slash) and the group's name. |

## Conventions

- Requests and responses are JSON (`content-type: application/json`) except the event page and the calendar feed.
- Errors are `{ "error": "<message>" }` with the status code given below.
- A route that takes a body answers 400 when the body is missing, larger than 16 KiB or not valid JSON.
- Organiser routes need `Authorization: Bearer <api key>`: 401 when the header is missing or the key unknown. Routes
  marked *event's organiser* answer 403 to any other organiser.
- An unknown event id answers 404.

## Events

An event has:

| field | rules |
| --- | --- |
| `id` | Chosen by the service: 16 lower-case hex digits. |
| `title` | Text, 1 to 120 characters, one line. |
| `description` | Text, 0 to 4000 characters. May hold line breaks (`\n`). Optional, `""` when left out. |
| `location` | Text, 1 to 200 characters, one line. |
| `startsAt`, `endsAt` | Times written `YYYY-MM-DDTHH:MM:SSZ` or `YYYY-MM-DDTHH:MM:SS.sssZ` (UTC). `endsAt` is after `startsAt`. Returned as `Date.prototype.toISOString` writes them. |

**Text** is whatever the organiser typed: any characters, including `&`, `<`, `>`, quotes and apostrophes, which the
service keeps and shows exactly as typed. Leading and trailing whitespace is removed before the length is checked.
*One line* means no control characters (U+0000 to U+001F and U+007F); `description` may also hold `\n` but no other
control character. Lengths count characters as JavaScript strings do (`string.length`).

The event JSON returned by the routes below is
`{ id, title, description, location, startsAt, endsAt, organiser: { name }, going }` where `going` is the number of
RSVPs.

## RSVPs

An RSVP has a `name` (text, 1 to 80 characters, one line) and an `email` (at most 254 characters, exactly one `@`
with something before and after it, no whitespace or control characters). One RSVP per email address and event;
addresses are compared case-insensitively.

## Routes

### `POST /events` (organiser)

Body `{ title, description?, location, startsAt, endsAt }`. 201 with the event JSON; 400 when a field breaks the
rules above.

### `PATCH /events/:id` (event's organiser)

Body with any of `title`, `description`, `location`, `startsAt`, `endsAt`; the other fields stay as they are. The
result must still satisfy every rule. 200 with the event JSON; 400 as above.

### `GET /events/:id` (public)

200 with the event JSON.

### `GET /events?q=<text>` (public)

200 `{ "events": [ ... ] }`: the upcoming events (those whose `endsAt` is later than now), earliest `startsAt`
first. With `q`, only the events whose title, description or location contains `q` (the query string value after
URL decoding, compared case-insensitively as plain text).

### `GET /e/:id` (public)

The event's page, `content-type: text/html; charset=utf-8`. It holds:

- a `<title>` element: `<event title> · <group name>`;
- `<meta property="og:title" content="...">` with the event title and `<meta property="og:description"
  content="...">` with the first 200 characters of the description, for link previews in chat apps;
- the title as the page heading, the start and end time, the description with its line breaks kept, and the
  location as a link to the map search `https://maps.example.org/search?q=<location>` (the location as one query
  parameter value);
- a `<script type="application/ld+json">` element holding a schema.org event for search engines:
  `{ "@context": "https://schema.org", "@type": "Event", "name": <title>, "description": <description>,
  "startDate": <startsAt>, "endDate": <endsAt>, "location": { "@type": "Place", "name": <location> } }`.

Every text shows as typed.

### `GET /calendar.ics` (public)

`content-type: text/calendar; charset=utf-8`. An iCalendar document (RFC 5545) with one `VEVENT` per upcoming event:
`UID:<id>@<host of baseUrl>`, `DTSTAMP` (now), `DTSTART`, `DTEND` (UTC, `20261203T180000Z`), `SUMMARY` (title),
`DESCRIPTION`, `LOCATION` and `URL:<baseUrl>/e/<id>`. Text values are escaped as RFC 5545 section 3.3.11 says,
lines end with CRLF and are folded at 75 octets (section 3.1).

### `POST /events/:id/rsvps` (public)

Body `{ name, email }`. 201 `{ "ok": true }`; 400 when a field breaks the rules; 409 when this address already said
it is coming. Sends the confirmation mail to `email`:

- subject `You're going: <title>`;
- `text`: a plain text body greeting the person by name and giving the title, the start time, the location and the
  page address `<baseUrl>/e/<id>`;
- `html`: the same content as an HTML document.

### `POST /events/:id/reminders` (event's organiser)

No body. 202 `{ "sent": <number of RSVPs> }` and one reminder mail to every RSVP:

- subject `Reminder: <title>`;
- `text` and `html` as for the confirmation mail.

### `GET /health`

200 `{ "ok": true }`.
