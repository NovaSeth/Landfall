# Landfall: rules for agents working on this repository

This repository is the `landfall` Claude Code plugin (`plugins/landfall/`), its marketplace (`.claude-plugin/`), its tests (`tests/`) and the benchmark that measures it (`bench/`).

## Gate

- `npm test` runs the unit tests and proves every benchmark task valid (pristine fails, reference passes, naive fails where it should). Node 22 or newer, zero dependencies.
- `node plugins/landfall/bin/landfall check` is this repository's own definition of done.
- Benchmark sessions cost money and count against usage limits: run `bench/run.mjs` only when asked, never in a loop, never with artificial CPU load beside it.

## Constraints

1. Every component must earn its place with a measured effect in `docs/benchmark.md`. A component without a number is removed or marked unmeasured in the README. Numbers, not adjectives.
2. The plugin text (`rules.md`, `reference/`, `skills/`, `agents/`) is written without knowledge of `bench/tasks/`. Whoever edits the plugin text does not read the tasks; whoever writes tasks does not tune them to the plugin text. Tune on the `dev` split only; report on `test`.
3. The benchmark never drops a failing case, compares arms on the same tasks at the same time, and reports cost and time beside quality.
4. Always-on context stays under 900 tokens (`claude plugin details` for the listing, plus the rules file). The rules file stays within 190 words.
5. Hooks never run project code, never block twice in a row, and end in "allow" on anything unexpected. Each hook stays under one second.
6. No state in the working tree: Landfall writes only inside `<git-dir>/landfall/`. No global configuration writes.
7. One source of truth per fact. English only. Zero runtime dependencies. bash 3.2 and Linux both work.
8. The repository holds finished solutions only: no plans, analyses or process notes.

## Changes

- A change comes with a test that fails without it.
- A secret-shaped literal never enters the repository: tests assemble such strings at run time.
- Commit messages in English with a conventional prefix (`feat:`, `fix:`, `docs:`, `test:`, `bench:`, `chore:`).
