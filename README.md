# Landfall

A definition of done for coding agents, and the numbers to check whether it helps.

Landfall is a small Claude Code plugin. It gives the model a short set of working rules, runs your project's own checks before work is called done, offers an independent security and code review on request, and ships the benchmark that measures all of this against doing nothing.

## Does it help?

<!-- results:start -->
The main run has not finished yet.
<!-- results:end -->

How these numbers were produced, what was fixed before the first session, and what they do not show: [docs/benchmark.md](docs/benchmark.md). Re-run them yourself: `node bench/run.mjs --out bench/results/mine --arms bare,landfall --tasks main`.

## How it works

```
session starts ──► the rules enter the context (190 words, once)
                   test first · security by surface · smallest diff · honest report

you ask for a change ──► the model works
                         touching auth, tenant data, paths, SQL, HTML, webhooks, money, concurrency?
                         it loads the checklist for that surface (the "secure" skill)

the model says "done" ──► Stop hook: did this session change code, and has the gate
                          run on exactly this code? If not: one reminder, never two.

landfall check ──► your test, lint and type-check commands, plus any check you name
                   then the diff: a committed credential, a conflict marker or a focused
                   test fails it; skipped tests, lost assertions, untested changes,
                   leftovers and new dependencies are noted
                   exit 0 pass · 1 fail · 2 could not run

/landfall:review ──► two reviewers that never saw how the code was written:
                     security (OWASP) and code; a blocking finding needs a reproduction
```

Nothing else happens. There is no task state, no approval step, no hook on tool calls, and nothing is written into your working tree: the gate keeps one receipt and one log inside `.git/landfall/`.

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

The gate is an ordinary command and works without Claude Code:

```sh
landfall check                          # the change against HEAD
landfall check --base origin/main --strict   # in CI: against the target branch, notes fail too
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

Examples for legacy and mixed repositories, CI snippets and a pilot plan: [docs/adoption.md](docs/adoption.md).

## What it does not do

- It does not make code secure. The checklist and the reviewers lower the odds of a known class of mistake; they are not an audit.
- It does not sandbox or police commands. Claude Code's permission modes and sandbox do that; Landfall 2 tried to do it with a hook and blocked 7% of harmless commands.
- It does not run your tests from a hook. Hooks never execute project code; the model runs the gate under your permission settings.
- It does not manage tasks, branches or merges.
- The gate needs a POSIX shell. Windows without WSL is not supported.

## Why it is this small

Landfall 2 was 28,000 lines: a task state machine, a trust store, a command guard, a dashboard. Its own benchmark showed it scoring below bare Claude Code at 1.8 times the cost, failing on process, not on code. An independent 1,320-session comparison of skill packs published in November 2026 found the same for the whole category. Version 3 keeps only what has a reason to change the outcome, and measures each part: [docs/benchmark.md](docs/benchmark.md).

## Licence

MIT.
