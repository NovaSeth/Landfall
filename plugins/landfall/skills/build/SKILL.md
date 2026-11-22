---
name: build
description: Use when asked to implement a feature, fix a bug or make any other code change that is more than a typo or an obviously trivial one-file edit.
argument-hint: "<the change to make>"
---

# Build

The change: $ARGUMENTS (when empty, the request in the conversation).

If it turns out to be a typo or an obviously trivial one-file change, make it, run `landfall check` and stop. The loop below is for everything else.

1. **Understand.** Read the code you will change, its callers and its tests (`rg` or `grep` through Bash). Write the acceptance criteria: what must be true afterwards, each as an input or action and its observable result, error cases included. Load the `landfall:secure` skill: each of its headings is a risk surface. For every surface the change touches, add what its section requires to the criteria, because a task rarely states its security requirements. If two readings of the task lead to different code and the repository does not settle it, take the one the code supports and say which in the report; ask first only when a wrong guess is hard to undo (stored data, a public interface, removed behaviour).
2. **Failing test first.** Write a test for each criterion, through the public interface, in the project's own test style and location. Run it and see it fail on the assertion about the missing behaviour, not on an import error or a typo. A test that passes before the change proves nothing about the change: fix the test. Code you must change that has no tests: pin its current behaviour with a test first.
3. **Smallest code that passes.** Run the new tests until they pass. Reuse the helpers, patterns and naming already in the repository. Write nothing the criteria do not need: no extra option, abstraction, fallback, refactor, rename, reformat, comment that restates the code, or dependency the standard library can replace. Use only APIs and packages you have confirmed exist here. Let errors propagate unless a criterion says how to handle them; an error inside a security check denies.
4. **Hostile re-read, once.** Read the whole change (`git status --short` for new files, then the diff) as a reviewer who wants to reject it:
   - Security: for each touched surface, hold every line of its section in `landfall:secure` against the diff. A missing control is a defect even when every test is green.
   - Scope: a hunk the task did not ask for, structure built for a need nobody stated, leftovers (debug output, TODO, commented-out code, unused import, stray file).
   - Tests: would each new test fail with the change reverted or the behaviour broken? Does it assert a value, a status or a state, not just "defined" or "does not throw"? Does it mock the thing it claims to test?

   Fix every blocking finding (wrong behaviour, an exploitable weakness, data loss, a failing, weakened or vacuous test); fix a note or list it as open. Do not start a second round.
5. **Gate, on the final code.** Run `landfall check` on its own, not through a pipe (a pipe hides its exit code), and read the output. If you committed during the work, add `--since <the commit you started from>` so that the diff inspection sees the whole change. Fix each note the gate prints or answer it in one line of the report. Any edit after the gate means running it again.
6. **Report.** Changed: files and behaviour. Verified: each command you ran with its result (exit code, tests passed and failed) and the test you saw fail first. Open: unanswered notes, assumptions, what you could not verify, problems you saw outside the task and left alone. Claim nothing you did not run in this session. If the change touched a risk surface, end with one line offering `/landfall:review`; do not run it unasked.

## When the gate does not pass

- Exit 1: read the first failing command or `FAIL` finding and fix the code. Do not edit, skip or delete the test, loosen the lint or type-check configuration, or add an ignore comment. One exception: a test that contradicts the stated requirement. Implement the requirement, update that test, say so in the report.
- A failure your change did not cause: show that the same command fails on the commit you started from (a temporary `git worktree` keeps your work untouched), report it, and leave it alone.
- Exit 0 but the `test` line says `none`, or the test command ran zero tests: nothing was verified. Find the project's test command (README, CI configuration, manifest scripts), run it directly, and report that the gate ran no tests.
- Exit 2: the gate could not run, because the `--base` or `--since` value or `landfall.json` is wrong, or because git could not show the change; the output says which. Correct the value and run it again; if git is the cause, report what the output says. A broken `landfall.json` is the project's file: report it and run the project's commands directly. Exit 2 is never a pass.
- The same failure after three attempts: stop and report what fails, what you tried and the cause you suspect.

## When the task cannot be done as asked

The requirement contradicts itself or behaviour it must keep, or it needs access or data you do not have: stop. Do not special-case the test inputs, hard-code the expected value, stub the result or change a test until it passes. Say what blocks the task, show the evidence (path:line, the command and its output) and give the options. A precise "this cannot be done as asked, because ..." is a correct result.
