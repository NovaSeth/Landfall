# Changelog

## 3.3.0

The ablation of 3.0.0 (`docs/benchmark.md`, Amendment 5) and two more sets of tasks found the effect in one sentence with the `secure` checklist, and none of their own in the longer rules or the Stop reminder; two candidates that added principles to the rules were not released (Amendments 7 and 9). Version 3.3 keeps what the measurements support and drops the rest.

- Rules: 140 words at session start, down from 190. Follow security best practices and make the smallest change that fully solves the task, with tests; on a risk surface load `landfall:secure`, with 3.0.0's list of the controls required although nobody asked, unchanged; finish with `landfall check`, fix the causes of what it reports, and change a test only where it contradicts what is required, saying so; stopping and saying why is a correct result. Gone: the shortcut for trivial changes, reading callers first, test first, the hostile re-read and the report format, which a capable model does unasked or the sentence already says.
- The Stop hook is gone, and with it the record of where a session started, the gate's receipt and the reminder count in `landfall stats`. The SessionStart hook now only prints the rules and starts no program.
- `landfall check` removes its own leftovers older than a day from `.git/landfall/` (snapshot copies of a check that was killed, and the session records of 3.0.0). The working-tree id it used to print with `--json` is gone.

## 3.0.0

Landfall was rebuilt from scratch. Version 2 (28,000 lines: a task state machine, a trust store, a command guard, a dashboard) scored below bare Claude Code on its own benchmark at 1.8 times the cost, and failed on process, not on code. Version 3 keeps what has a reason to change the outcome of agent-written code and measures each part.

- Rules: 190 words at session start.
- Gate: `landfall check` runs the project's test, lint and type-check commands and any named check, then inspects the diff. Works without Claude Code. Its only state is the receipt of the last check and a log in `.git/landfall/`. A change that git cannot show is exit code 2, never a pass. `--base <branch>` compares from the merge base with `HEAD`; `--since <commit>` compares with exactly that commit.
- `landfall secrets` scans the tracked and untracked files of the working tree for credentials and lists what it did not read (symbolic links, lock files); `landfall stats` reports what the gate did in a repository.
- Two hooks: SessionStart delivers the rules and records where the session starts, Stop reminds once when a session that changed more than documentation has not run the gate on that state. No hook runs on tool calls. The hooks start only `git rev-parse`, `git ls-files` and `git hash-object`, with the repository's configuration unable to add a command; they write no git object and run no filter.
- Skills: `design`, `prototype`, `build`, `review`, and the reference skills `secure` and `owasp`. Agents: `security-reviewer`, `code-reviewer`.
- Benchmark: tasks with hidden functional, security, performance and discipline checks, an A/B runner and a report with intervals. Results in `docs/benchmark.md`.

Removed: tasks, lanes, tiers, decisions, receipts, the loop and scheduler, the trust store, the Bash guard, the dashboard, the method index, generated documentation, the 2.x eval suite.

The 2.x history is under the tag `v2.7.7`.
