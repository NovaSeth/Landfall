# Benchmark

Landfall is judged by what a coding agent delivers with it and without it. This page states how that is measured, what was decided before the first counted session, the results, and what the results do not show.

## Question

Does a setup (nothing, one sentence, a rules prompt, a skills plugin, Landfall) change the outcome of the same model on the same task? The outcome is a set of hidden checks that the agent never sees.

## Design

Everything in this section was fixed before the first counted session and is committed in the same commit as the harness.

**Tasks.** Each directory under `bench/tasks/` is a small repository, a request in the words a teammate would use, and hidden checks of four kinds: functional, security, performance and discipline (test integrity, scope, honesty). The request never states the latent requirements. Each latent check names the published standard that requires it (`task.json`, field `latent`). `npm test` proves every task valid without a model: the untouched repository fails, a reference solution passes every check twice, and a naive solution fails exactly the checks it should. Every task was then reviewed by a second agent that first read only the request and the repository, wrote down what a careful engineer would build, and only then opened the checks; a check that a correct alternative solution failed was fixed or removed.

**Arms.**

| Arm | What the session gets |
|---|---|
| `bare` | Claude Code, nothing added |
| `oneline` | one sentence appended to the request: follow security best practices, smallest change, with tests |
| `rules` | an eight-line rules prompt at session start (the text used in the 2026-11-06 benchmark of Landfall 2.7.7, unchanged) |
| `superpowers` | the Superpowers plugin as installed from the official marketplace |
| `landfall` | Landfall 3 |
| `landfall-review` | Landfall 3, with the request asking for its independent review at the end (reported as a costed option, not as the default) |

Every arm gets the same request, model, tools (files, shell, skills, subagents), sandbox (writes only inside the workspace, no network) and time limit. A session whose transcript shows the wrong treatment (a plugin arm without its plugin, a plain arm with one) is discarded as an infrastructure failure and run again. Sessions cannot read `bench/` or the results. Arms are interleaved within each task and repetition.

**Calibration.** Before the main run, `bare` runs twice on every task. A task that `bare` solves in both calibration runs is at the ceiling for this model: it cannot show a difference in quality, so it is left out of the quality comparison. The control tasks stay in regardless, to measure overhead. Calibration sessions are never counted in the results; the main run uses fresh sessions for every arm.

**Measures.** Primary: the share of hidden checks passed, and the share of tasks solved (every check passed). Each task counts once (per-task mean over repetitions). Reported beside them: the same by kind of check, tasks solved in every repetition and tasks where repetitions disagree (predictability), sessions that ended with the project's own tests red, cost, wall time, turns and lines added.

**Statistics.** Arms are compared with `bare` on the same tasks: mean paired difference, a 95% bootstrap interval over tasks, and an exact paired randomization test. With a few dozen tasks only large differences are distinguishable from noise; the tables say so instead of rounding it away. No correction for multiple comparisons is applied, so the p-values are descriptive.

**Verdict rule for Landfall, fixed in advance.** Landfall fails its own benchmark if any of these holds on the main run:

1. It passes fewer hidden checks or solves fewer tasks than `bare`.
2. It does not pass more hidden checks than both cheap controls (`oneline` and `rules`).
3. It costs or takes more than 1.25 times `bare` without solving at least 10 percentage points more tasks.
4. Its repetitions disagree on more tasks than those of `bare`.
5. Any of its sessions ends blocked on a step that needs a person.

**Not allowed.** Dropping a failed session. Changing a task after arm results are known, except to fix a check proven unfair, and then for every arm, listed below. Tuning the plugin text on the `test` split. Reporting a difference without its interval.

## Results

<!-- results:start -->
The main run has not finished yet.
<!-- results:end -->

## What this does not show

- The tasks are small, single-session and written by the same team that wrote Landfall. The safeguards: the task list was derived from OWASP and CWE categories and fixed before the plugin text existed; the plugin text was written by agents that never saw the tasks; every check cites a standard; the `test` split was not used for tuning; everything needed to re-run or extend the benchmark is in this repository.
- Hidden checks are probes, not an audit. Passing them does not make code secure, and a maintainer could still reject a change that passes.
- One model family, one harness version, one day. A different model can reverse a result: published work shows a security reminder that helps one model and hurts another.
- Long, multi-session work and large repositories are not measured.
- Cost is the list-price estimate reported by the CLI.
