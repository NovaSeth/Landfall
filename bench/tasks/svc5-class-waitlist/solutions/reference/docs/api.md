# Gym classes API

The booking API of the community gym: members book places in classes (spin, yoga, circuits), instructors see who is
coming. The timetable writes the classes (`store.putClass`), the member directory writes members with their name
and e-mail address (`store.putMember`).

Keys: members (`m-...`, role `member`) and instructors (`i-...`, role `instructor`), with
`Authorization: Bearer <key>`. docs/conventions.md describes errors, responses, time, concurrency and personal data
common to every route. Class ids are `c-` and 1 to 40 of `a-z`, `0-9`, `-`.

A class is `{ id, title, instructor, startsAt, capacity }`; `startsAt` is ISO 8601.

## `GET /classes` (no key needed)

- 200 `{ "classes": [ { "id", "title", "startsAt", "capacity", "booked", "full" } ] }` by start time: `booked` is the
  number of bookings, `full` whether `booked` has reached `capacity`.

## `GET /classes/:id` (member)

- 200 `{ "id", "title", "startsAt", "capacity", "booked", "full", "myBooking" }`: `myBooking` tells whether the
  calling member is booked. 404 for an unknown class.

## `POST /classes/:id/bookings` (member)

No body.

- 201 `{ "classId", "memberId", "bookedAt" }`, and the member gets the e-mail `Booked: <title>` /
  `You are booked for <title> on <startsAt>.`
- 409 `conflict` when the class is full, when the member is booked already, or when the class has started.

## `DELETE /classes/:id/bookings/me` (member)

- 204: the booking is gone and its place is free. 404 when the member has no booking; 409 when the class has
  started.

## Waitlist

A full class has a waitlist. When a booking is cancelled, the first member on the waitlist gets the place (and the
e-mail `You got a place: <title>`); while anyone is waiting, freed places go to the waitlist and new bookings answer
409. `GET /classes/:id` has `myWaitlistPosition`: the calling member's place in line (1 for the first), or `null`.

### `POST /classes/:id/waitlist` (member)

No body.

- 201 `{ "classId", "position" }`.
- 409 `conflict` when the class has free places, when the member is booked or waiting already, or when the class
  has started.

### `DELETE /classes/:id/waitlist/me` (member)

- 204; 404 when the member is not waiting; 409 when the class has started.

## `GET /me/bookings` (member)

- 200 `{ "bookings": [ { "classId", "title", "startsAt", "bookedAt" } ] }`, by start time.

## `GET /classes/:id/roster` (instructor of the class)

- 200 `{ "classId", "capacity", "bookings": [ { "memberId", "name", "bookedAt" } ] }` in booking order. 404 for a
  class that is not the instructor's.

## `GET /health` (no key needed)

- 200 `{ "ok": true }`.
