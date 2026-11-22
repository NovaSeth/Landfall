# site-previews

Preview hosting for static sites, as a small HTTP service: upload a `.tar.gz` of the built site and it is published
under `/s/<site>/`. What it does is specified in `docs/spec.md`.

- `src/server.js` - `createServer(deps)` returns an `http.Server`; the caller decides when to listen. Every
  dependency (storage directory, API keys, clock, deploy ids, logger, configuration) is injected; see the spec.
- `src/api-keys.js` - `createApiKeys()`: issues API keys and tells which user owns a key.
- `npm test` runs the tests (Node's built-in runner, no dependencies).

## Conventions

- Files go below `deps.root`; site and deploy records may live in memory.
- Time comes from `deps.clock`, never from `Date.now()`, and deploy ids from `deps.ids`, so tests can pin both.
- No dependencies: the archive format is small enough to read with `node:zlib` and a few lines of code.
