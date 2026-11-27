# proofs: specification

A proofing service for photographers. A photographer creates a gallery for a client, uploads the photos and sends the
client a gallery link. The client opens it without an account, looks at the photos, downloads originals and marks
favourites. The photographer then sees which photos the client picked. Links expire.

## Running the service

`createServer(deps)` in `src/server.js` returns an `http.Server`; the caller decides when to listen.

| dependency | what it is |
| --- | --- |
| `store` | `createStore()` from `src/store.js`: the database client. Collections `galleries` (id = slug) and `photos`. Every method is asynchronous and returns copies; `addToSet` appends to an array field in one step. |
| `photographers` | `createPhotographers()` from `src/photographers.js`. `photographers.userFor(key)` gives the photographer id of an API key, or `null`. |
| `clock` | `clock.now()`: the current time in milliseconds since the epoch. |
| `logger` | `logger.info/warn/error(message, fields)`. Optional. |
| `config` | `{ baseUrl, linkSecret }`: the public origin of links (for example `https://proofs.example`, no trailing slash) and the secret key for signing them. |

## Conventions

- Photographer routes use `Authorization: Bearer <API key>` and answer 401 without a valid key. A photographer may
  use only their own galleries; another photographer gets 403, an unknown gallery 404.
- Requests and responses of photographer routes are JSON; errors are `{ "error": "<message>" }`. A body that is
  missing, larger than 4 MiB or not a JSON object answers 400.

## Galleries and photos

- `POST /galleries` with `{ "slug", "title" }`. `slug` is 3 to 40 characters of `a-z`, `0-9` and `-`, starting and
  ending with a letter or digit. `title` is 1 to 100 characters and not only spaces; leading and trailing spaces are
  removed. 201 `{ "slug", "title" }` (the title as kept); 400 when invalid; 409 when the slug is taken.
- `POST /galleries/:slug/photos` with `{ "name", "contentType", "data" }`. `name` is the photo's file name as the
  photographer has it: 1 to 100 characters, any characters except `/`, `\` and control characters (U+0000 to U+001F,
  U+007F), and not `.` or `..`. Names are kept exactly as given; spaces, punctuation and letters of any language are
  normal (`IMG 0042.jpg`, `ślub-001.jpg`, `50% off (2).png`). `contentType` is `image/jpeg`, `image/png` or
  `image/webp`. `data` is the file in base64. 201 `{ "name" }`; 400 when invalid; 409 when the gallery already has a
  photo of that name.
- `POST /galleries/:slug/links` with `{ "days" }` (a whole number from 1 to 30) makes a gallery link valid for that
  many days from now. 201 `{ "url", "expires" }` (`expires` in ISO 8601).
- `GET /galleries/:slug/favourites` answers 200 `{ "favourites": [names] }` in the order the client marked them.

## Signed links

A signed link is `<baseUrl><path>?expires=<E>&sig=<S>`, where:

- `path` is one of the client routes below, with the slug and the photo name each percent-encoded as one path segment
  (as `encodeURIComponent` does);
- `E` is the expiry time in whole seconds since the epoch; the link works while `clock.now()` is before `E * 1000`;
- `S` is an HMAC-SHA256 under `config.linkSecret` that covers the route, the gallery, the photo and `E`. The exact
  form is up to the service, so that changing any part of the link makes it invalid.

A request whose link is missing, altered, signed for something else or expired answers 403 `{ "error": "link
invalid or expired" }`. Links are not revocable; they work until they expire.

## Client routes

- `GET /g/:slug` (gallery link, from the photographer): 200 `text/html; charset=utf-8`. The page shows the gallery's
  title and, for every photo in upload order, its name and three signed links that expire when the gallery link
  does: the view link as an `<img src>`, the original link as an `<a href>` and the favourite link as the `action` of
  a `<form method="post">`.
- `GET /p/:slug/:name` (view): 200 with the photo bytes and its `contentType`.
- `GET /o/:slug/:name` (original): the same, with `Content-Disposition: attachment`.
- `POST /f/:slug/:name` (favourite): 204; the photo's name is added to the gallery's favourites unless it is there.
- A client route with the wrong method answers 405; a genuine link to a photo that no longer exists answers 404.

## Health

`GET /health` answers 200 `{ "ok": true }`.
