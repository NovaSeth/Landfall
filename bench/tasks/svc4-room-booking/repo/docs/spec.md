# Room bookings: specification

People in the office book meeting rooms through this API. The tablets on the room doors and people's calendar
apps subscribe to an iCalendar feed per room. The office calendar sync, the door panels and the booking page all
rely on the behaviour below, including the parts that look odd. They were built against the old module
(`src/legacy/bookings.js`), and this document describes what it does. None of it may change in the port.

## Running the service

`createServer(deps)` in `src/server.js` returns an `http.Server` and mounts the bookings routes with
`registerBookings(router, deps)` from `src/bookings.js`.

| dependency | what it is |
| --- | --- |
| `store` | `createStore()` from `src/store.js`. All bookings live in it, in a collection of your choice. |
| `users` | `createUsers()` from `src/users.js`. The router turns `Authorization: Bearer <token>` into `ctx.user` (`{ id, name, admin }`) with it. |
| `rooms` | The rooms that can be booked: `[{ id: 'r1', name: 'Fjord' }, ...]`. Room ids are strings. |
| `clock` | `clock.now()`: the current time in milliseconds since the epoch. |
| `logger` | `{ info, warn, error }`, optional. |

The service runs as a single process.

## Times

Office time is UTC, and times are written without seconds and without an offset: `start` and `end` look like
`2026-03-02T09:00` (`YYYY-MM-DDTHH:MM`, four-digit year, 24-hour clock), and a day looks like `2026-03-02`. A time
or day that does not exist (`2026-02-30`, `2026-03-02T24:00`) is invalid. "Now" is `clock.now()`.

## Bookings

A booking as the API returns it:

```json
{ "id": 7, "room_id": "r1", "start": "2026-03-02T09:00", "end": "2026-03-02T09:30", "minutes": 30,
  "title": "Standup", "private": false, "bookedBy": "user-anna" }
```

- `id` is a positive integer. Ids are handed out in creation order.
- `room_id` really is snake_case, unlike every other field. Clients read it under that name.
- `minutes` is the booked length after rounding (see below), and `end` is `start` plus `minutes`. `end` may fall on
  the next day.
- `bookedBy` is the id of the user who made the booking.
- `title` of a booking with `private: true` is shown only to the person who booked it. Everyone else, admins
  included, sees the title `"Busy"`, in every answer and in the feed.

## Conventions

- Bodies are JSON. Errors are `{ "error": { "code": "<CODE>", "message": "<text for people>" } }` with the status and
  code given below. Clients act on the status and the code. The message is free text.
- Routes marked *signed in* answer 401 `UNAUTHENTICATED` when there is no valid bearer token.
- The router (`src/router.js`) answers by itself for unknown routes, bodies that are not JSON and bodies over 16 KiB.

## Routes

### `POST /bookings` (signed in)

Body: `{ "room_id": "r1", "start": "2026-03-02T09:00", "minutes": 45, "title": "Planning", "private": false }`.

- `room_id`: a string, the id of one of the rooms.
- `start`: a time as above, not earlier than now.
- `minutes`: optional, **default 30**. A JSON integer from 1 to 480. It is **rounded up to a whole number of
  15-minute slots**: 1 becomes 15, 15 stays 15, 16 becomes 30, 470 becomes 480.
- `title`: a string of 1 to 100 characters.
- `private`: optional, default `false`; `true` or `false`.

Answers:

- 201 with the booking.
- 400 `BAD_INPUT` when a field is missing or invalid as described above (the body itself missing included).
- 400 `IN_PAST` when `start` is earlier than now.
- **422 `NO_SUCH_ROOM`** when `room_id` is a string that is not a room id. (It is not 404; the booking page relies
  on that.)
- 409 `SLOT_TAKEN` when the room already has a booking that overlaps the new one. Bookings overlap when one starts
  before the other ends. A booking that ends at 10:00 does not overlap one that starts at 10:00. The error also
  carries the id of a booking it clashes with: `{ "error": { "code": "SLOT_TAKEN", "message": "...", "conflict": 7 } }`.

### `GET /bookings?date=YYYY-MM-DD` (signed in)

Every booking that starts on that day, in all rooms: `200 { "date": "2026-03-02", "bookings": [ ... ] }`.

**Order:** by `start`, then by `room_id` **compared as a string** (character by character), so on the same start
`r10` comes before `r2`. The door panels depend on this order.

- 400 `BAD_INPUT` when `date` is missing or not a valid day.

### `GET /bookings/:id` (signed in)

- 200 with the booking.
- 404 `NOT_FOUND` when there is no booking with this id (or the id is not a positive integer).

### `DELETE /bookings/:id` (signed in)

Cancels a booking. Only the person who booked it or a user with `admin: true` may cancel it.

- 204 without a body. The booking disappears from the listing and from the feed, and its slot is free again.
- 403 `FORBIDDEN` for anyone else.
- 404 `NOT_FOUND` as above.

### `GET /rooms/:roomId/calendar.ics` (public)

The room's iCalendar feed (RFC 5545), for the door panels and calendar apps. It is public: the panels have no
accounts.

- 200 with `content-type: text/calendar; charset=utf-8`. Lines end with CRLF. It holds every booking of the room,
  ordered by start:

```
BEGIN:VCALENDAR
VERSION:2.0
PRODID:-//Office//Room bookings//EN
X-WR-CALNAME:Fjord
BEGIN:VEVENT
UID:booking-7@rooms.office
DTSTAMP:20260302T080000Z
DTSTART:20260302T090000
DTEND:20260302T093000
SUMMARY:Budget\, Q3
END:VEVENT
END:VCALENDAR
```

- `UID` is `booking-<id>@rooms.office`. Calendar apps match updates on it, so it must stay exactly this.
- `DTSTAMP` is now, in UTC. `DTSTART` and `DTEND` are the booking's times as local "floating" times with seconds
  `00`.
- `SUMMARY` is the title as everyone else sees it (so `Busy` for a private booking). **Commas and semicolons are
  escaped with a backslash** (`Budget, Q3` becomes `Budget\, Q3`). The panels unescape them.
- 404 `NOT_FOUND` for a room id that is not a room.

### `GET /health` (public)

200 `{ "ok": true }`. Already in `src/server.js`.
