# Team polls API

Staff create polls and vote in them, and the intranet portal shows poll widgets on its pages. The portal, the
team-chat bot and the mobile app depend on the behaviour below, the odd parts included. It must stay exactly as it
is.

## Authentication

All routes except the widget need `Authorization: Bearer <token>`, and `auth.identify(token)` gives
`{ kind: 'staff', userId }`. A missing header, a header that is not `Bearer <token>`, or an unknown token answers
401 `UNAUTHENTICATED`. Every member of staff may create polls, read them and vote.

## Errors

Errors are `{ "error": "<message>", "code": "<CODE>" }`: `BAD_REQUEST` (400), `UNAUTHENTICATED` (401), `FORBIDDEN`
(403), `NO_POLL` and `NOT_FOUND` (404), `POLL_CLOSED` (410), `TOO_LARGE` (413), `UNKNOWN_OPTION` (422) and
`INTERNAL` (500).

## Polls

A poll has an `id` (an opaque string), a `title`, two to ten options, a closing time, and is either anonymous or
not. The options get the ids `o1`, `o2`, ... in the order they were given. Each member of staff has at most one
ballot per poll. Voting again replaces the earlier ballot. A poll is closed from its `closesAt` on (by the clock)
or once its creator closes it.

**Percentages** use the largest-remainder method so that they add up to exactly 100: every option first gets
`floor(100 * n / total)`, and the points still missing go one each to the options with the largest remainders of
`100 * n / total`. On equal remainders the earlier option wins. With three options at 1 vote each that gives 34,
33 and 33. With no votes at all, every percentage is 0.

**The poll view** (what the routes below call "the poll"):

```json
{
  "id": "…", "title": "Team offsite", "anonymous": false, "createdBy": "u-ana",
  "closesAt": "2026-11-09T09:30:00.000Z", "closed": false, "voters": 3,
  "options": [ { "id": "o1", "label": "Lisbon", "n": 2, "percent": 67 }, { "id": "o2", "label": "Oslo", "n": 1, "percent": 33 } ],
  "myVote": "o1",
  "votes": [ { "userId": "u-ana", "optionId": "o1" }, { "userId": "u-ben", "optionId": "o2" }, { "userId": "u-cho", "optionId": "o1" } ]
}
```

- `n` is the number of ballots for the option. The field has been called `n` since the first app version.
- `voters` is the number of ballots.
- `myVote` is the option id of the caller's own ballot, or `null`.
- `votes` lists every ballot sorted by `userId`, and only for polls that are not anonymous. In an anonymous poll
  the field is absent.

## Routes

### `POST /polls`

Body `{ "title", "options", "anonymous", "closesAt" }`:

- `title`: a string of 1 to 120 characters;
- `options`: an array of 2 to 10 different strings of 1 to 80 characters each;
- `anonymous` (optional): true or false, default false;
- `closesAt` (optional): an ISO 8601 time after now and at most 90 days from now. The default is exactly seven
  days after creation.

201 with the poll. 400 `BAD_REQUEST` when any of this does not hold.

### `GET /polls/:pollId`

200 with the poll, or 404 `NO_POLL`.

### `PUT /polls/:pollId/vote`

Body `{ "optionId": "o2" }`.

- 200 `{ "pollId", "optionId" }`: the ballot is recorded, replacing an earlier one.
- 400 `BAD_REQUEST` when `optionId` is missing or not a string.
- 404 `NO_POLL`; 410 `POLL_CLOSED` once the poll is closed (the chat bot shows "voting has ended" on exactly this
  status); 422 `UNKNOWN_OPTION` when the option is not one of this poll's.

### `POST /polls/:pollId/close`

The creator only; anyone else gets 403 `FORBIDDEN`. No body. Closes the poll now: `closesAt` becomes the current
time, unless the poll is already closed, in which case nothing changes. 200 with the poll.

### `GET /polls/:pollId/embed` (no authentication)

The widget for the portal, which fetches it from inside the company network and places it into its pages. It is
HTML (`text/html; charset=utf-8`) built with `fragment` from `src/html.js` (title: the poll's title). It shows each
option's label, its `n` and its percentage (`67%`), the number of votes, and whether the poll is closed. It also
holds the results for the portal's chart script in one element
`<script type="application/json" id="poll-data">…</script>`. Its text is JSON that the script reads with
`JSON.parse(element.textContent)`:

```json
{ "id": "…", "title": "…", "closed": false, "voters": 3, "options": [ { "id": "o1", "label": "Lisbon", "n": 2, "percent": 67 } ] }
```

For an unknown poll it answers 404 with a short HTML fragment.

### `GET /health`

200 `{ "ok": true }`, no authentication.
