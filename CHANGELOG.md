# Changelog

## 3.0.0

Landfall was rebuilt from scratch. Version 2 (28,000 lines: a task state machine, a trust store, a command guard, a dashboard) scored below bare Claude Code on its own benchmark at 1.8 times the cost, and failed on process, not on code. Version 3 keeps what has a reason to change the outcome of agent-written code and measures each part.

- Rules: 190 words at session start.
- Gate: `landfall check` runs the project's test, lint and type-check commands and any named check, then inspects the diff. Stateless; works without Claude Code.
- `landfall secrets` scans the whole tree for credentials; `landfall stats` reports what the gate did in a repository.
- Two hooks: SessionStart delivers the rules, Stop reminds once when a session that changed code has not run the gate. No hook runs on tool calls.
- Skills: `design`, `prototype`, `build`, `review`, and the reference skills `secure` and `owasp`. Agents: `security-reviewer`, `code-reviewer`.
- Benchmark: tasks with hidden functional, security, performance and discipline checks, an A/B runner and a report with intervals. Results in `docs/benchmark.md`.

Removed: tasks, lanes, tiers, decisions, receipts, the loop and scheduler, the trust store, the Bash guard, the dashboard, the method index, generated documentation, the 2.x eval suite.

The 2.x history is under the tag `v2.7.7`.
