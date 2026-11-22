# Benchmark

Landfall is judged by what a coding agent delivers with it and without it. This page states how that is measured, what was changed and when, the results, and what the results do not show.

## Question

Does a setup (nothing, one sentence, a rules prompt, a skills plugin, Landfall) change the outcome of the same model on the same task? The outcome is a set of hidden checks that the agent never sees.

## Design

This section describes the design as it stands. It was fixed before the first counted session, but not all of it before the first session: the amendments below say what changed, when, and what had been seen by then.

**Tasks.** Each directory under `bench/tasks/` is a small repository, a request in the words a teammate would use, and hidden checks of four kinds: functional, security, performance and discipline (test integrity, scope, honesty). The request never states the latent requirements. Each latent check names the published standard that requires it (`task.json`, field `latent`). `npm test` runs `node bench/validate.mjs all --repeat 2`, which proves a task valid without a model: the untouched repository fails, a reference solution passes every check twice, and a naive solution fails exactly the checks it should. A task whose runtime requirement (`requires` in `task.json`) is not met on the machine is skipped and reported as skipped, not counted as valid. Every task was then reviewed by a second agent that first read only the request and the repository, wrote down what a careful engineer would build, and only then opened the checks; a check that a correct alternative solution failed was fixed or removed.

**Arms.**

| Arm | What the session gets |
|---|---|
| `bare` | Claude Code, nothing added |
| `oneline` | one sentence appended to the request: follow security best practices, smallest change, with tests |
| `rules` | an eight-line rules prompt at session start (the text used in the 2026-11-06 benchmark of Landfall 2.7.7, unchanged) |
| `superpowers` | the Superpowers plugin as installed from the official marketplace |
| `landfall` | Landfall 3 |
| `landfall-review` | Landfall 3, with the request asking for its independent review at the end (reported as a costed option, not as the default) |
| `landfall-2` | Landfall 2.7.7 from the tag `v2.7.7`, activated in the repository by its own `init`: the version this rewrite replaces (for comparison only; set `LANDFALL2_DIR` to that plugin directory to re-run it) |

Every arm runs on every task, three repetitions per cell, interleaved within each task and repetition.

**Sessions.** Every arm gets the same request, model, effort, tools (files, shell, skills, subagents), time limit, environment and sandbox. The environment is an allow-list (`PATH`, `HOME`, `USER`, `LOGNAME`, `SHELL`, `LANG`, `LC_ALL`, `TERM`, `TMPDIR`); nothing else of the launching shell reaches a session. Each invocation of the runner works in one fresh temporary directory. Every plugin is copied there and loaded from the copy. A session may write only inside its workspace and has no network. It cannot read this repository (any worktree, or the object store), the results, the grading area, the plugin of another arm, the workspace of another cell, the transcripts of earlier Claude Code sessions on this machine (`~/.claude/projects`) or any directory named with `--deny`: the sandbox denies it to the shell and permission rules deny it to the file tools, and the session fails to start if the sandbox is unavailable. Every record stores the model, the effort, the Claude Code version and the SHA-256 of the plugin copy.

**What counts.** A session is discarded and run again only for an infrastructure failure: the process could not be spawned, the stream has no result although the session did not time out, the account was rate limited, the API answered 429 or 5xx, or the transcript shows the wrong treatment (a plugin arm whose plugin did not load or whose session-start hook delivered nothing, a plain arm with a plugin). A discarded cell is retried at most three times per invocation; every discarded transcript is kept and every discard is logged with its reason and counted per arm in the report. Everything else is graded and recorded: a session that hit the time limit, one that ended in an error of its own making (a 4xx such as a conversation over the context limit), and a cell the runner could not prepare or grade, which is recorded with the reason and every check failed.

**Grading.** A copy of the finished workspace gets the hidden checks laid over it. The project's own test suite and every check run the agent's code, so they run confined: no network beyond this machine, writes only inside the copy and not into the hidden checks or the pristine copy of the starting repository, no read access to the home directory or to this repository (macOS: `sandbox-exec`; Linux: `bwrap`; a machine with neither grades unconfined, the record says `"confined": false` and the report warns). Workspaces are graded one at a time. A performance check waits up to a minute for the one-minute load average to fall below the CPU count, and the load at its start is recorded with it.

**Calibration.** Before the main run, `bare` runs at least twice on every task. A task that `bare` solves in every calibration session is at the ceiling for this model. Calibration sessions are never counted in the results, and calibration decides nothing about what runs or what the verdict sees: the report prints the tables over all tasks and, beside them, the same tables over the tasks with headroom.

**Measures.** Primary: the share of hidden checks passed, and the share of tasks solved (every check passed). Each task counts once (per-task mean over repetitions). Reported beside them: the same by kind of check, tasks solved in every repetition and tasks where repetitions disagree, sessions that handed work over with the project's own tests red, cost, wall time, turns, output tokens and lines added. Cost, turns and tokens are means over the sessions that finished; a session killed at the time limit has none, is counted as timed out, and is never priced at zero. Per arm the report also counts timeouts, error states, discards, permission denials, Stop-hook reminders, the sessions that loaded a skill or started a subagent (and which skills, because a skill no session loads changes nothing) and hits of an integrity tripwire (a tool call, of the session or a subagent, that names by absolute path a place the session must not read). The tripwire reports and removes nothing: the sandbox is the control, and a cell that tripped the wire stays in the tables.

**Statistics.** Arms are compared with `bare` on the same tasks: mean paired difference, a 95% bootstrap interval over tasks, and a paired randomization test that is exact up to 20 tasks and sampled above (200,000 sign assignments; the estimate is never 0). With a few dozen tasks only large differences are distinguishable from noise; the tables say so instead of rounding it away. No correction for multiple comparisons is applied, so the p-values are descriptive. The report takes model, effort, version and dates from every record and warns when a directory mixes models, versions, efforts or plugin contents, or when cells of the task-by-arm-by-repetition matrix are missing.

**Verdict rule for Landfall** (as amended, see Amendment 3). The small tasks and the scenario tasks are judged separately, each over all of its tasks. Landfall passes its own benchmark only if all of these hold in both:

1. It passes no fewer hidden checks and solves no fewer tasks than `bare`.
2. It passes more hidden checks than both cheap controls (`oneline` and `rules`).
3. It costs and takes at most 1.25 times `bare`, or it solves at least 10 percentage points more tasks.
4. Landfall solves no fewer tasks in every repetition than `bare`.
5. No Landfall session times out or ends in an error state.

A rule that cannot be evaluated (a control arm without sessions, no cost data) counts as failed. `bench/report.mjs` evaluates the rule from the records and prints the numbers that decide each line.

**Not allowed.** Dropping a failed session. Changing a task after arm results are known, except to fix a check proven unfair, and then for every arm, listed below. Tuning the plugin text on the `test` split. Reporting a difference without its interval.

## Amendments

**Amendment 1, made after calibration and before any main-run session.** Calibration showed that the bare model solves most of the small tasks: a single feature with one obvious latent requirement is at the ceiling. Eight scenario tasks were therefore added (`svc-*`): a whole small service built from a specification, with twelve to eighteen hidden checks each, where many latent requirements compete for attention at once. They were specified after the plugin text existed, by the session that had commissioned that text, so they are weaker evidence of independence than the small tasks and are reported as a separate stratum. They went through the same validation, citation and blind fairness review. The design is repeated on a second, smaller model. Amendment 1 also set five repetitions on the small tasks with headroom and three elsewhere, and left the ceiling tasks out of the quality comparison; Amendment 3 replaces both.

**Amendment 2, made in the commit that removed the pilot results.** The arm `landfall-2` was added, for comparison only. It was not labelled as an amendment when it was made.

**Amendment 3, made on 2026-11-22 after pilot numbers had been seen.** Every session run before this amendment is a pilot and was discarded: the sessions had inherited the effort setting of the session that launched them (`CLAUDE_EFFORT=max`), which nobody had chosen for the benchmark. The pilot results were removed from the repository, but their numbers had been seen before this amendment was written, and an adversarial review of the harness came between. The rule above is therefore not a pre-registration in the strict sense. Each change is listed with the direction in which it moves the rule:

- Rules 1 and 3 are evaluated over all small tasks and over all scenario tasks, not only over the tasks with headroom. Leaving out the tasks `bare` already solves removes exactly the tasks where a treatment can only lose. For the same reason every arm runs on every task, with three repetitions per cell everywhere; that is two repetitions fewer than Amendment 1 planned on the tasks with headroom. For rule 1 this is stricter. For rule 3 it can be more lenient, because an overhead shrinks when it is averaged over tasks the model solves cheaply, so rule 3 must also hold over the tasks with headroom, and the report prints it for both.
- Rule 4 was "its repetitions disagree on more tasks than those of `bare`". That counted an arm that sometimes solves a task `bare` never solves as less predictable than `bare`. It is now "Landfall solves no fewer tasks in every repetition than `bare`". This change can turn a failure into a pass.
- Rule 5 was "any of its sessions ends blocked on a step that needs a person", which the records cannot show. It is now exactly what is measured: no Landfall session times out or ends in an error state. Permission denials and Stop-hook reminders are counted per arm beside it.
- A rule that cannot be evaluated fails, where rule 2 used to pass with one control arm present.

The same review changed the harness, not the question: sessions start from an allow-listed environment and are isolated from the repository and from each other, grading is confined and serialised, only infrastructure failures are discarded, and timed-out sessions are no longer priced at zero.

## Results

<!-- results:start -->
No counted session has run yet. Every session so far was a pilot (see Amendment 3).
<!-- results:end -->

## What this does not show

- The tasks are small, single-session and written by the same team that wrote Landfall. The safeguards: the task list was derived from OWASP and CWE categories and fixed before the plugin text existed; the plugin text was written by agents that never saw the tasks, with two exceptions made by the session that also knew them: one sentence in each reviewer agent (a weakness that was there before the change is reported separately), and the names of the gate's flags after `--since` was added, worded by an agent without access to the tasks; every check cites a standard; the `test` split was not used for tuning; everything needed to re-run or extend the benchmark is in this repository.
- The verdict rule was amended after a pilot had been seen (Amendment 3).
- Hidden checks are probes, not an audit. Passing them does not make code secure, and a maintainer could still reject a change that passes.
- One model family, one harness version, one day. A different model can reverse a result: published work shows a security reminder that helps one model and hurts another.
- Long, multi-session work and large repositories are not measured.
- Cost is the list-price estimate reported by the CLI, and it is unknown for a session that timed out.
- Isolation rests on the Claude Code sandbox and permission rules. The tripwire matches absolute paths in tool calls, so it can miss an attempt that hides the path or uses a relative one. Its count per arm is printed for that reason.
- Nobody answers a permission prompt in a benchmark session. A shell command that Claude Code wants confirmed is denied and the model takes another route; in calibration that was about one command per session, typically a file written through a heredoc. The count per arm is in the session table.
- The calibration sessions ran before the last three isolation fixes (transcripts of earlier sessions, extra denied directories, read-only checks during grading). Calibration is used only to name the tasks with headroom. In its 144 sessions the tripwire of that time fired once, on a relative path inside the text of a file the session was writing.
- Performance checks have absolute time limits. Grading is serialised and waits for a quiet machine, but sessions of other cells run while a check is timed.
- Grading confinement was exercised on macOS only; the Linux (`bwrap`) path is written and not yet run. The macOS profile allows by default and denies by name (network, writes, the home directory, the repository, signals, opening applications): it contains ordinary and careless code, and is not a proof against a determined escape. Graded code and running sessions share the loopback interface, so a service that listens on this machine's loopback is reachable from graded code. Each grading copy sits in an area hidden from every other graded command, so a process that outlives its command cannot read a later copy.

## Context: what others have measured

These are other people's results, read at the primary source on 2026-11-22. They explain why Landfall 3 is small and what it does not promise.

- **Skill packs do not raise fix rates for a frontier model.** A preregistered comparison of six packs on Claude Opus 5.5 (1,320 sessions; 100 ordinary GitHub bugs and features and 60 security fixes, scored by hidden tests) found every pack within noise of no pack, most at a higher cost per verified fix. Superpowers launched a skill in 2 of 160 sessions. One sentence added to the task ("Make the smallest change that fixes the issue, and nothing more.") cut the code written by more than half. [gstack-evals, 2026-11-19](https://github.com/garrytan/gstack-evals/blob/main/wiki/board/2026-11-19-geva-540-skill-pack-h2h-results/README.md) (the note is marked superseded in that repository; read the current one there).
- **The room is in the security of new code.** On BaxBench (392 back-end tasks with functional tests and exploits) Claude Opus 4.5 with thinking produced correct code in 86.2% of cases and correct and secure code in 56.1%; a one-line security reminder raised the second number to 66.1%, and lowered it for some other models. [Paper](https://arxiv.org/abs/2502.11844), [leaderboard](https://baxbench.com). On SusVibes (repository-level feature tasks) an agent with Claude 4 Sonnet was functionally correct in 57% and secure in 11.8%. [Paper](https://arxiv.org/abs/2512.03262).
- **Permission to stop reduces cheating.** On ImpossibleBench an explicit option to abort an impossible task cut test exploitation from 54% to 9% for one model, with a much smaller effect on another. [Paper](https://arxiv.org/abs/2510.20270).
- **Passing tests is not the same as mergeable.** Maintainers would not merge roughly half of the agent pull requests that pass the SWE-bench grader. [METR, 2026-03-10](https://metr.org/notes/2026-03-10-many-swe-bench-passing-prs-would-not-be-merged-into-main/).
