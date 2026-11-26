# teamspace

Shared workspaces for small teams: workspaces, their members, and personal access tokens. Node 22, no dependencies.

- `docs/conventions.md`: signing in, roles, errors, lists, links, logging.
- `docs/members.md`, `docs/tokens.md`: the modules.
- `src/app.js`: `createApp(deps)` and the router. `src/modules/`: one file per module. `src/lib/`: helpers.
- `src/store.js`, `src/users.js`, `src/sessions.js`: the database client, user accounts and browser sessions.
- `npm test` runs the tests.
