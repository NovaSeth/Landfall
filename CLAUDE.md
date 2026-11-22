# Landfall: rules for agents working on this repository

This repository is the `landfall` Claude Code plugin (`plugins/landfall/`), its marketplace (`.claude-plugin/`), its tests (`tests/`) and the benchmark that measures it (`bench/`).

## Gate

- `npm test` runs the unit tests and proves every benchmark task valid (pristine fails, reference passes, naive fails where it should). Node 22 or newer, zero dependencies.
- `node plugins/landfall/bin/landfall check` is this repository's own definition of done.
- Benchmark sessions cost money and count against usage limits: run `bench/run.mjs` only when asked, never in a loop, never with artificial CPU load beside it.

## Constraints

1. Every component must earn its place with a measured effect in `docs/benchmark.md`. A component without a number is removed or marked unmeasured in the README. Numbers, not adjectives.
2. The plugin text (`rules.md`, `skills/`, `agents/`) is written without knowledge of `bench/tasks/`. Whoever edits the plugin text does not read the tasks; whoever writes tasks does not tune them to the plugin text. Tune on the `dev` split only; report on `test`.
3. The benchmark never drops a failing case, compares arms on the same tasks at the same time, and reports cost and time beside quality.
4. Always-on context stays under 900 tokens (`claude plugin details` for the listing, plus the rules file). The rules file stays within 190 words.
5. Hooks never run project code, never block twice in a row, and end in "allow" on anything unexpected. The only programs a hook starts are `git rev-parse`, `git ls-files` and `git hash-object`; `git add`, filters and diffs belong to `landfall check`. Every git call goes through `git()` in `lib/git.mjs`, which hardens it against the repository's configuration. A hook takes well under a second on an ordinary repository and gives up after 8.
6. No state in the working tree: Landfall writes only inside `<git-dir>/landfall/`, never through a symbolic link, and adds nothing to the repository's object store. No global configuration writes. Files a project controls are read only through `readRegular` in `lib/files.mjs`.
7. One source of truth per fact. English only. Zero runtime dependencies. bash 3.2 and Linux both work.
8. The repository holds finished solutions only: no plans, analyses or process notes.
9. Small on purpose. Landfall says what done is and checks it; it does not list what is forbidden or police how the work is done, and it keeps no process state. `plugins/landfall/lib` stays within 1,200 lines: a new part replaces something, or it does not come in.
10. No work twice. Checks belong to the change, not to a task: a piece of a larger change runs its own quick tests, and the gate and the review run once on the whole, then again only on what changed.

## Changes

- A change comes with a test that fails without it.
- A secret-shaped literal never enters the repository: tests assemble such strings at run time.
- Tests do not depend on the machine's git configuration: `tests/helpers.mjs` switches the global and system files off for the test process and its children.
- Commit messages in English with a conventional prefix (`feat:`, `fix:`, `docs:`, `test:`, `bench:`, `chore:`).
