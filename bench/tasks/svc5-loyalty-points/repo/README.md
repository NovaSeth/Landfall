# beanstamp-loyalty

The loyalty service behind the Beanstamp coffee shops: tills report purchases, members collect and redeem points,
the back office makes adjustments. `docs/api.md` is the contract clients are built against.

## Layout

- `src/server.js`: `createServer(deps)` returns an `http.Server`; the caller decides when to listen.
- `src/app.js`: the project's HTTP layer (routes, JSON bodies, replies). New code is written against it.
- `src/store.js`: `createStore()`, the loyalty store. It has the interface of the database client used in production:
  asynchronous, one round trip per call, returns copies.
- `src/auth.js`: `createAuth()`, which issues bearer tokens and tells which principal a token belongs to.
- `src/rewards.js`: the reward catalogue.
- `legacy/`: the loyalty module as it ran on the old gateway (hand-rolled router, callback db). It is being retired.
- `npm test` runs the tests (Node's built-in runner, no dependencies).

## Dependencies of `createServer`

| dep | what it is |
| --- | --- |
| `store` | `createStore()` from `src/store.js`. All member and entry data lives there. |
| `auth` | `createAuth()` from `src/auth.js`. `auth.identify(token)` gives the principal or `null`. |
| `clock` | `clock.now()` gives the current time in milliseconds since the epoch. Every timestamp comes from it. |
| `logger` | `logger.info(message, fields)`, `logger.warn(...)`, `logger.error(...)`. Optional; silent by default. |

## Conventions

- State lives in the injected store; nothing is kept in module globals.
- Time comes from `deps.clock`, never from `Date.now()` or `new Date()`, so tests can freeze it.
