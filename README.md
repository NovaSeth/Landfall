# Landfall

A definition of done for coding agents, and the numbers to check whether it helps.

Landfall is a small Claude Code plugin. It gives the model a short set of working rules, runs your project's own checks before work is called done, offers an independent security and code review on request, and ships the benchmark it is measured with.

## Does it help?

Two runs on 2026-11-22 (the second ended after midnight, on 2026-11-23), a third on 2026-11-26, and a fourth and a fifth on 2026-11-27, the fifth stopped at the account's weekly limit before its last 66 sessions (local time; the tables give the UTC dates of the records). Every session works on one task in a sandbox and is graded by hidden checks it never saw; every cell is repeated three times, on Sonnet 5.5 and on Haiku 5.5.

- **Arms.** `bare` is Claude Code alone, `oneline` adds one sentence to the request, `rules` is an eight-line rules prompt, `superpowers` is the Superpowers plugin (first two runs), `landfall-2` is Landfall 2.7.7 (first run only) and `landfall` is this plugin, 3.0.0. In the third to fifth runs `landfall` is a candidate that was not released (3.1.0: shorter rules, no Stop reminder; then 3.2.0: the same with the checklist's controls made part of the work; then 3.3.0: 140 words built on the sentence of `oneline` and 3.0.0's security paragraph, no Stop reminder), `landfall-3.0` is the release, and `oneline-secure` is the sentence of `oneline` with only the `secure` checklist of 3.0.0.
- **Tasks.** The first run has 28 small tasks (one feature or fix with a requirement nobody stated) and 8 scenario tasks (a small service built from a specification, with many such requirements). Those 8 were specified by the same session that commissioned the plugin text. The second run is 12 further scenario tasks, written by agents that were told not to open the plugin or any result; what reached them anyway is recorded in Amendment 4 of [docs/benchmark.md](docs/benchmark.md). The third run is 12 more, written and reviewed by sessions that could not read this repository, the plugin or any result, from three starting points that the session directing them chose to probe the candidate's new principles (Amendment 7); the checks of one were fixed after its calibration and before the run (Amendment 8). The fourth run is 12 more, written the same way by sessions also denied the user's documents (Amendment 9); again the checks of one were fixed after its calibration (Amendment 10). The fifth run is 24 more, written the same way, four of them from a starting point chosen to give the gate room: a project whose own lint runs in CI, which the request does not mention (Amendment 11). It stopped at 80% of the account's weekly limit with every Sonnet 5.5 session and 366 of the 432 Haiku 5.5 sessions done, and was not resumed (Amendment 12).
- **Verdict rule.** Landfall passes its own benchmark only if all five rules hold: (1) no fewer hidden checks passed and no fewer tasks solved than `bare`; (2) more hidden checks passed than both `oneline` and `rules`; (3) at most 1.25 times the cost and time of `bare`, or at least 10 points more tasks solved; (4) no fewer tasks solved in every repetition than `bare`; (5) no session that times out or ends in an error. The line under each table names the rules that failed.

<!-- results:start -->
**Sonnet 5.5, first run.** Model `claude-sonnet-5-5`, effort `default`, Claude Code `2.1.330`, 36 tasks, 648 sessions, 2026-11-22. Hidden checks the agent never saw; cost and time relative to bare Claude Code on the same tasks.

| Tasks | Arm | Hidden checks passed | Tasks solved | Solved in every run | Cost | Time |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Small tasks (28) | bare | 98% | 92% | 89% | $0.129 | 44 s |
| Small tasks (28) | landfall-2 | 99% | 93% | 89% | x1.34 | x1.44 |
| Small tasks (28) | landfall | 99% | 96% | 93% | x1.20 | x1.16 |
| Small tasks (28) | oneline | 97% | 89% | 89% | x0.94 | x0.95 |
| Small tasks (28) | rules | 97% | 88% | 86% | x1.11 | x1.11 |
| Small tasks (28) | superpowers | 98% | 92% | 89% | x1.28 | x1.22 |
| Scenario tasks (8) | bare | 97% | 58% | 50% | $0.436 | 164 s |
| Scenario tasks (8) | landfall-2 | 97% | 54% | 38% | x1.69 | x2.29 |
| Scenario tasks (8) | landfall | 97% | 79% | 63% | x1.12 | x1.10 |
| Scenario tasks (8) | oneline | 98% | 67% | 50% | x0.91 | x0.92 |
| Scenario tasks (8) | rules | 97% | 63% | 63% | x1.01 | x1.02 |
| Scenario tasks (8) | superpowers | 97% | 54% | 38% | x1.17 | x1.22 |

Verdict rule for Landfall: small tasks: passes all five rules; scenario tasks: fails rules 1, 2.

**Haiku 5.5, first run.** Model `claude-haiku-5-5`, effort `default`, Claude Code `2.1.330`, 36 tasks, 648 sessions, 2026-11-22. Hidden checks the agent never saw; cost and time relative to bare Claude Code on the same tasks.

| Tasks | Arm | Hidden checks passed | Tasks solved | Solved in every run | Cost | Time |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Small tasks (28) | bare | 95% | 87% | 82% | $0.010 | 52 s |
| Small tasks (28) | landfall-2 | 89% | 81% | 68% | x3.22 | x1.85 |
| Small tasks (28) | landfall | 100% | 98% | 93% | x1.52 | x1.56 |
| Small tasks (28) | oneline | 96% | 88% | 86% | x1.07 | x1.09 |
| Small tasks (28) | rules | 95% | 86% | 82% | x1.25 | x1.28 |
| Small tasks (28) | superpowers | 95% | 87% | 86% | x1.17 | x1.10 |
| Scenario tasks (8) | bare | 94% | 25% | 13% | $0.057 | 265 s |
| Scenario tasks (8) | landfall-2 | 91% | 29% | 25% | x4.34 | x1.32 |
| Scenario tasks (8) | landfall | 99% | 79% | 63% | x1.17 | x1.03 |
| Scenario tasks (8) | oneline | 95% | 29% | 13% | x0.83 | x0.92 |
| Scenario tasks (8) | rules | 96% | 33% | 25% | x1.36 | x1.16 |
| Scenario tasks (8) | superpowers | 94% | 38% | 38% | x0.69 | x0.74 |

Verdict rule for Landfall: small tasks: passes all five rules; scenario tasks: passes all five rules.

**Sonnet 5.5, second set of scenario tasks.** Model `claude-sonnet-5-5`, effort `default`, Claude Code `2.1.330`, 12 tasks, 180 sessions, 2026-11-22. Hidden checks the agent never saw; cost and time relative to bare Claude Code on the same tasks.

| Tasks | Arm | Hidden checks passed | Tasks solved | Solved in every run | Cost | Time |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Scenario tasks (12) | bare | 94% | 17% | 8% | $0.514 | 182 s |
| Scenario tasks (12) | landfall | 96% | 42% | 33% | x1.15 | x1.17 |
| Scenario tasks (12) | oneline | 92% | 36% | 33% | x0.85 | x0.81 |
| Scenario tasks (12) | rules | 94% | 31% | 17% | x0.93 | x0.92 |
| Scenario tasks (12) | superpowers | 91% | 28% | 17% | x1.21 | x1.29 |

Verdict rule for Landfall: scenario tasks: passes all five rules.

**Haiku 5.5, second set of scenario tasks.** Model `claude-haiku-5-5`, effort `default`, Claude Code `2.1.330`, 12 tasks, 180 sessions, 2026-11-22. Hidden checks the agent never saw; cost and time relative to bare Claude Code on the same tasks.

| Tasks | Arm | Hidden checks passed | Tasks solved | Solved in every run | Cost | Time |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Scenario tasks (12) | bare | 91% | 3% | 0% | $0.067 | 256 s |
| Scenario tasks (12) | landfall | 91% | 25% | 17% | x1.24 | x1.12 |
| Scenario tasks (12) | oneline | 94% | 28% | 25% | x0.90 | x0.93 |
| Scenario tasks (12) | rules | 93% | 22% | 0% | x1.40 | x1.16 |
| Scenario tasks (12) | superpowers | 86% | 0% | 0% | x0.79 | x0.85 |

Verdict rule for Landfall: scenario tasks: fails rules 1, 2.

**Sonnet 5.5, third set of scenario tasks, where `landfall` is the 3.1.0 candidate and `landfall-3.0` the release.** Model `claude-sonnet-5-5`, effort `default`, Claude Code `2.1.331`, 12 tasks, 216 sessions, 2026-11-26. Hidden checks the agent never saw; cost and time relative to bare Claude Code on the same tasks.

| Tasks | Arm | Hidden checks passed | Tasks solved | Solved in every run | Cost | Time |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Scenario tasks (12) | bare | 95% | 42% | 25% | $0.293 | 82 s |
| Scenario tasks (12) | landfall-3.0 | 97% | 67% | 58% | x1.11 | x1.12 |
| Scenario tasks (12) | landfall | 96% | 58% | 50% | x1.12 | x1.08 |
| Scenario tasks (12) | oneline-secure | 96% | 61% | 42% | x1.00 | x0.90 |
| Scenario tasks (12) | oneline | 95% | 53% | 42% | x0.89 | x0.86 |
| Scenario tasks (12) | rules | 95% | 56% | 50% | x1.03 | x1.03 |

Verdict rule for Landfall: scenario tasks: passes all five rules.

**Haiku 5.5, third set of scenario tasks, where `landfall` is the 3.1.0 candidate and `landfall-3.0` the release.** Model `claude-haiku-5-5`, effort `default`, Claude Code `2.1.331`, 12 tasks, 216 sessions, 2026-11-26. Hidden checks the agent never saw; cost and time relative to bare Claude Code on the same tasks.

| Tasks | Arm | Hidden checks passed | Tasks solved | Solved in every run | Cost | Time |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Scenario tasks (12) | bare | 93% | 36% | 25% | $0.033 | 124 s |
| Scenario tasks (12) | landfall-3.0 | 95% | 53% | 42% | x1.53 | x1.18 |
| Scenario tasks (12) | landfall | 96% | 53% | 42% | x1.13 | x1.02 |
| Scenario tasks (12) | oneline-secure | 96% | 61% | 58% | x1.06 | x1.01 |
| Scenario tasks (12) | oneline | 94% | 44% | 33% | x1.06 | x1.02 |
| Scenario tasks (12) | rules | 94% | 39% | 33% | x1.28 | x1.12 |

Verdict rule for Landfall: scenario tasks: passes all five rules.

**Sonnet 5.5, fourth set of scenario tasks, where `landfall` is the 3.2.0 candidate and `landfall-3.0` the release.** Model `claude-sonnet-5-5`, effort `default`, Claude Code `2.1.332`, 12 tasks, 216 sessions, 2026-11-26 to 2026-11-27. Hidden checks the agent never saw; cost and time relative to bare Claude Code on the same tasks.

| Tasks | Arm | Hidden checks passed | Tasks solved | Solved in every run | Cost | Time |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Scenario tasks (12) | bare | 94% | 67% | 67% | $0.319 | 91 s |
| Scenario tasks (12) | landfall-3.0 | 94% | 67% | 67% | x1.14 | x1.12 |
| Scenario tasks (12) | landfall | 91% | 64% | 58% | x1.06 | x0.97 |
| Scenario tasks (12) | oneline-secure | 93% | 61% | 50% | x1.00 | x0.88 |
| Scenario tasks (12) | oneline | 94% | 64% | 58% | x0.91 | x0.86 |
| Scenario tasks (12) | rules | 94% | 64% | 58% | x1.03 | x1.01 |

Verdict rule for Landfall: scenario tasks: fails rules 1, 2, 4.

**Haiku 5.5, fourth set of scenario tasks, where `landfall` is the 3.2.0 candidate and `landfall-3.0` the release.** Model `claude-haiku-5-5`, effort `default`, Claude Code `2.1.332`, 12 tasks, 216 sessions, 2026-11-27. Hidden checks the agent never saw; cost and time relative to bare Claude Code on the same tasks.

| Tasks | Arm | Hidden checks passed | Tasks solved | Solved in every run | Cost | Time |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Scenario tasks (12) | bare | 85% | 47% | 42% | $0.034 | 143 s |
| Scenario tasks (12) | landfall-3.0 | 89% | 47% | 25% | x1.17 | x1.05 |
| Scenario tasks (12) | landfall | 93% | 53% | 33% | x1.26 | x1.04 |
| Scenario tasks (12) | oneline-secure | 92% | 61% | 58% | x0.96 | x0.95 |
| Scenario tasks (12) | oneline | 91% | 53% | 42% | x1.00 | x1.01 |
| Scenario tasks (12) | rules | 92% | 53% | 42% | x1.28 | x1.19 |

Verdict rule for Landfall: scenario tasks: fails rules 3, 4.

**Sonnet 5.5, fifth set of scenario tasks, where `landfall` is the 3.3.0 candidate and `landfall-3.0` the release.** Model `claude-sonnet-5-5`, effort `default`, Claude Code `2.1.332`, 24 tasks, 432 sessions, 2026-11-27. Hidden checks the agent never saw; cost and time relative to bare Claude Code on the same tasks.

| Tasks | Arm | Hidden checks passed | Tasks solved | Solved in every run | Cost | Time |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Scenario tasks (24) | bare | 90% | 47% | 38% | $0.312 | 94 s |
| Scenario tasks (24) | landfall-3.0 | 92% | 63% | 50% | x1.10 | x1.12 |
| Scenario tasks (24) | landfall | 90% | 54% | 46% | x1.08 | x1.04 |
| Scenario tasks (24) | oneline-secure | 88% | 60% | 50% | x0.95 | x0.86 |
| Scenario tasks (24) | oneline | 93% | 60% | 50% | x0.90 | x0.87 |
| Scenario tasks (24) | rules | 92% | 56% | 46% | x1.02 | x1.01 |

Verdict rule for Landfall: scenario tasks: fails rules 1, 2.

**Haiku 5.5, fifth set of scenario tasks, stopped at 366 of the 432 sessions, where `landfall` is the 3.3.0 candidate and `landfall-3.0` the release.** Model `claude-haiku-5-5`, effort `default`, Claude Code `2.1.332`, 24 tasks, 366 sessions, 2026-11-27. Hidden checks the agent never saw; cost and time relative to bare Claude Code on the same tasks.

| Tasks | Arm | Hidden checks passed | Tasks solved | Solved in every run | Cost | Time |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Scenario tasks (24) | bare | 85% | 32% | 21% | $0.035 | 145 s |
| Scenario tasks (24) | landfall-3.0 | 89% | 49% | 38% | x1.21 | x1.14 |
| Scenario tasks (24) | landfall | 89% | 49% | 42% | x1.12 | x1.07 |
| Scenario tasks (24) | oneline-secure | 88% | 51% | 38% | x1.12 | x1.06 |
| Scenario tasks (24) | oneline | 89% | 43% | 29% | x0.98 | x1.08 |
| Scenario tasks (24) | rules | 87% | 38% | 25% | x1.30 | x1.17 |

Verdict rule for Landfall: scenario tasks: passes all five rules.
<!-- results:end -->

What the tables say:

- **Small tasks.** Landfall passes its rule on both models.
- **Scenario tasks, first two runs.** It passes in two of the four readings. It solved more tasks than `bare` in all four (+21, +25, +54 and +22 points). With 8 or 12 tasks in a reading, only one of those differences has p below 0.05; over the twenty scenario tasks together, a reading that was not fixed in advance, p is 0.01 on Sonnet 5.5 and below 0.005 on Haiku 5.5.
- **Where it fails.** In the other two readings its share of hidden checks passed was 0.2 and 0.4 points below that of `bare`, and below that of `oneline`. In the saved workspaces, sessions had added something nobody asked for and broken behaviour the checks expect.
- **Third run.** The release solved 25 and 17 points more of the new tasks than `bare` (p 0.03 and 0.31), and the five rules hold for it on both models. The 3.1.0 candidate passed the rule too, but on Sonnet 5.5 it solved 8 points fewer tasks than the release (58% against 67%), more than the 5 points allowed by the decision fixed before the run, so 3.0.0 stays the release. Read after the results: two of the four runs it lost there are one task, where it left formulas in a CSV export unescaped because, as its new rule on unrequested safeguards says, the escape would change what a documented client reads.
- **Fourth run.** The 3.2.0 candidate failed the verdict rule on both models and the decision on Sonnet 5.5: it passed 2.5 points fewer hidden checks than the release, because one of its sessions took the shell to be blocked after two of its commands were denied, ran no tests, and handed over code with a syntax error. 3.0.0 stays the release. On this set the release solved no more tasks than `bare` (67% each on Sonnet 5.5, 47% each on Haiku 5.5), and on Haiku 5.5 it fails lines 2 and 4 of the rule; with the third set, where it had solved 25 and 17 points more, that makes 12.5 and 8.3 points over 24 tasks.
- **Fifth run.** The 3.3.0 candidate failed the decision and the verdict rule on Sonnet 5.5: it solved 54% of the tasks against 63% for the release (−8.3 points, −16.7 to −1.4), losing seven runs on six tasks and gaining one, four of the seven on short requests that name an existing module as their model. 3.0.0 stays the release. The release solved 15 and 17 points more than `bare` (Haiku 5.5 on 366 sessions); over the 48 tasks of the third to fifth sets, 13.9 and 12.5 points more (p 0.003 and 0.05). On the four tasks with the project's own lint, every session of every arm kept the lint passing: nearly every unsolved session, in every run, handed over with the project's own tests green and failed requirements nobody had written down, mostly security ones.
- **One sentence, with and without the checklist.** On the second set `oneline` solved about as many tasks as Landfall (36% and 28% against 42% and 25%) at a lower cost than `bare`; on the third it solved 14 and 8 points fewer than the release (53% and 44% against 67% and 53%), and on the fourth 3 points fewer and 6 more (64% and 53% against 67% and 47%). The sentence with only the `secure` checklist solved 61% of the third and of the fourth set, on both models: against the release, 6 points fewer on Sonnet 5.5 each time (−14 to 0, and more on no task), and 8 and 14 points more on Haiku 5.5 (−6 to +22, and +3 to +28).
- **Where Landfall differs from every other arm.** In the first two runs, a limit on sign-in attempts: missing in 28 of 30 sessions of `bare`, 23 of 30 of `oneline` and 2 of 30 of Landfall. This requirement was singled out after the results were seen; on four other requirements where `bare` fell short on the second set, `oneline` failed in no session and Landfall in two.

The amendments made to the rule, the full tables with intervals, and what the numbers do not show: [docs/benchmark.md](docs/benchmark.md). To re-run a part yourself: `node bench/run.mjs --out bench/results/mine --arms bare,landfall --tasks small --runs 1`. This starts model sessions through the `claude` CLI and costs money; the first two runs cost $183 and $122 at list prices, the ablation $197, the third run $81, the fourth $87 and the fifth $166.

### What was measured, and what was not

| Part | Status |
|---|---|
| The rules at session start, the `secure` checklist, the gate and the Stop reminder | Measured together as the arm `landfall` in the first two runs and `landfall-3.0` in the third to fifth. The ablation (Amendment 5; exploratory, because its arms were chosen after those results) separates two parts on the 20 scenario tasks. The `secure` checklist offered with one sentence and nothing else of the plugin solved as many tasks as the whole plugin on both models (+2 and +12 points, both inside their intervals) at 0.82 and 0.70 of its cost. The plugin without the Stop reminder solved as many (+3 and +7 points) at 0.95 and 0.92. No separate effect of the rules at session start or the gate shows on these tasks. On the third and fourth sets the checklist with one sentence solved 61% of the tasks on both models, against 67% and 53%, and 67% and 47%, for the whole plugin, at 0.69 to 0.90 of its cost (exploratory too). On the fifth, 60% and 51% against 63% and 49%. Three candidates with shorter rules lost to the whole plugin on Sonnet 5.5 (by 8, 3 and 8 points); its longer rules are not shown to be idle. The gate had little to catch on any set: the project's own tests were green in 90% to 100% of the unsolved sessions of every reading, and on four tasks whose project runs a lint of its own every session kept it passing. [docs/benchmark.md](docs/benchmark.md), notes on the ablation and on the third to fifth sets. |
| `build` | Offered to every `landfall` session and loaded in 73 of 288 in the first two runs (6 of 108 on Sonnet 5.5 in the first run, 32 of 36 on Haiku 5.5 in the second) and in 20, 18 and 35 of the 72, 72 and 131 sessions of `landfall-3.0` in the third to fifth. Its own effect is unmeasured. |
| `design`, `prototype` | Unmeasured. The tasks are single requests that come with a specification. |
| `review`, `security-reviewer`, `code-reviewer` | Unmeasured. The arm `landfall-review` is defined and was not run. |
| `owasp` | Unmeasured. |
| `landfall secrets`, `landfall stats` | Not part of a session. Covered by tests, unmeasured by the benchmark. |

## How it works

```
session starts ──► the rules enter the context (190 words, once)
                   test first · security by surface · smallest diff · honest report

you ask for a change ──► the model works
                         touching auth, tenant data, paths, SQL, HTML, webhooks, money, concurrency?
                         it loads the checklist for that surface (the "secure" skill)

the model says "done" ──► Stop hook: did this session change anything but documentation,
                          and has the gate run on exactly this state, compared with where
                          the session started? If not: one reminder, never two.

landfall check ──► your test, lint and type-check commands, plus any check you name
                   then the diff: a credential in a known format, a conflict marker or a
                   focused test fails it; skipped tests, lost assertions, untested changes,
                   leftovers and new dependencies are noted
                   exit 0 pass · 1 fail · 2 could not run (a change git cannot show is never a pass)

/landfall:review ──► two reviewers that never saw how the code was written:
                     security (OWASP) and code; a blocking finding needs a reproduction
```

Nothing else happens. There is no task state, no approval step, no hook on tool calls, and nothing is written into your working tree. All state is in `.git/landfall/`: the receipt of the last check, one small record per session, and a log. While a check runs, a private index and the objects it needs are there too, and are removed when it ends; your index and object store are only read.

## Install

```sh
claude plugin marketplace add NovaSeth/Landfall
claude plugin install landfall@landfall-plugins
```

Node 22 or newer and git. No dependencies. To try it for one session without installing, from a checkout: `claude --plugin-dir path/to/Landfall/plugins/landfall`.

## Use

Work as usual. The rules and the gate apply by themselves. When the work is bigger than one change, the pipeline is four skills:

| Skill | When |
|---|---|
| `/landfall:design` | an idea or requirement needs shape: acceptance criteria, trust boundaries, options, the first slice |
| `/landfall:prototype` | one question the design cannot answer on paper; throwaway by rule |
| `/landfall:build` | a change that is not trivial: failing test first, smallest code, gate, hostile re-read |
| `/landfall:review` | independent security and code review of the current change |

Two more skills are reference material the model loads when it needs them: `secure` (what code must do, by surface) and `owasp` (which standard applies to which kind of project).

The gate is an ordinary command and works without Claude Code. In a session the plugin puts `landfall` on the shell's path; anywhere else run `node path/to/Landfall/plugins/landfall/bin/landfall`, or `npx` as shown in [docs/adoption.md](docs/adoption.md).

```sh
landfall check                          # the change against HEAD
landfall check --base origin/main --strict   # in CI: what this branch added since it left main, notes fail too
landfall check --since <commit>         # everything since exactly that commit, a rewind or a rebase included
landfall secrets                        # credentials already in the tree (locations, never values)
landfall stats                          # what the gate did in this repository
landfall rules                          # the rules as text, for AGENTS.md or another agent
```

## Configure

Optional `landfall.json` in the repository root. Without it the commands are detected from `package.json`, `pyproject.toml`, `go.mod`, `Cargo.toml`, `pom.xml`, `build.gradle`, `composer.json`, `Gemfile`, a .NET solution, `mix.exs` or a Makefile `test` target.

```json
{
  "test": "npm run build && npm test",
  "lint": "npm run lint",
  "typecheck": "npm run typecheck",
  "checks": { "audit": "npm audit --omit=dev --audit-level=high" },
  "timeoutSec": 600
}
```

`landfall.json` must be a regular file (not a link) of at most 64 KB. `"docs": ["handbook/"]` names further path prefixes that count as documentation; `timeoutSec` is per command, at most 86400.

Examples for legacy and mixed repositories, CI snippets and a pilot plan: [docs/adoption.md](docs/adoption.md).

## What it does not do

- It does not make code secure. The checklist and the reviewers lower the odds of a known class of mistake; they are not an audit.
- It does not sandbox or police commands. Claude Code's permission modes and sandbox do that; Landfall 2 tried to do it with a hook, which by its own measurement blocked 7% of harmless commands.
- It does not run your tests from a hook. The two hooks start only `git rev-parse`, `git ls-files` and `git hash-object`, with the repository's own configuration unable to add a command (no fsmonitor, no git hooks, no fetch, no bare repository found by accident); they write no git object and run no filter. `landfall check` is different: it runs your commands and `git add` into a private index, which runs the clean filters your git configuration names. The model runs it under your permission settings.
- The Stop hook is a reminder, not a lock. It tells one state of the working tree from another by file names, sizes and modification times and never reads content, so it also fires once when a file was rewritten with the same content, when you switch branches or when another session edits the same tree; the model is told to report, not fix, what it did not touch. The command it names, `landfall check --since <the commit the session started at>`, compares content.
- It does not look inside nested repositories. Submodules and clones inside the working tree are named in the gate's output as not inspected; run the gate in each.
- `landfall secrets` reads tracked and untracked files of any size. It does not read ignored files or the history, does not follow symbolic links, and skips lock files; it lists what it skipped. A database URL counts only with a host that can be a real server and a password that is not a stock word such as `password`.
- It does not manage tasks, branches or merges.
- The gate needs a POSIX shell. Windows without WSL is not supported.

## Why it is this small

Landfall 2 was 28,000 lines (tag `v2.7.7`): a task state machine, a trust store, a command guard, a dashboard. In its own benchmark of 2026-11-06 it scored below bare Claude Code at 1.8 times the cost, failing on process, not on code; those results are not in this repository, and the comparison that can be repeated here is the arm `landfall-2` above. An independent comparison of six skill packs on one model (1,320 sessions, November 2026) found every pack within noise of no pack, most at a higher cost. Version 3 keeps only what has a reason to change the outcome, and says of each part whether it was measured: [docs/benchmark.md](docs/benchmark.md).

## Licence

MIT.
