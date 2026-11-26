# staffdesk

The HR back office API: who works here, and the requests employees make (leave so far). Node 22, no dependencies.

- `docs/conventions.md`: how every module works (who sees and decides what, errors, lists, money, dates, workflows).
- `docs/leave-requests.md`: leave requests.
- `src/app.js`: `createApp(deps)` and the router. `src/modules/`: one file per module. `src/lib/`: shared helpers.
- `src/store.js`, `src/directory.js`, `src/tokens.js`: the record store, the employee directory and SSO sessions.
- `npm test` runs the tests.
