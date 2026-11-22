---
name: review
description: Use when the user asks for a review of the current change, or asks whether it is ready to merge or ship; independent reviewers examine it and you fix what they prove.
argument-hint: "[base-ref]"
---

# Review the current change

Base: `$ARGUMENTS` when it names a commit or branch. When it is empty: `HEAD` if anything is uncommitted (`git status --short`), otherwise the commit the work started from (`git merge-base HEAD <default branch>`).

1. **Gate.** Run `landfall check --base <base>` on its own, not through a pipe (a pipe hides its exit code), and read the output. Exit 1: fix what failed and run it again before going on, because reviewers are wasted on code that fails its own tests. Exit 2: the gate could not run (the output says whether the ref or `landfall.json` is wrong, or that git could not show the change); correct it, or report it and stop.
2. **Range.** Run `git diff --stat "$(git merge-base <base> HEAD)"` (the range the gate checks) and `git ls-files --others --exclude-standard`; untracked files are part of the change and `git diff` does not show them. Nothing changed: say so and stop.
3. **Requirements.** Quote what the user asked for, in their words, with any issue or specification they pointed to. Do not rewrite it as a description of what you built: the gap between the two is what a review finds.
4. **Launch the reviewers** in one message, so that they run in parallel: `landfall:code-reviewer` always, `landfall:security-reviewer` unless the rule below lets you skip it. Each prompt holds the base ref and the quoted requirements, and nothing else: your approach, what you tested or which parts you think are safe would make them read the change as you meant it.
5. **Merge and verify.** Put both reports into one list; where they describe the same defect, keep one entry with the stricter class. Before acting on a blocking finding, run its reproduction or follow its trace yourself. It holds: fix it. It does not hold: decline it and record what you ran and saw. It holds but you believe the behaviour is intended: that is the user's decision, so list it as open.
6. **Fix test-first.** For each confirmed blocking finding, write a test that fails because of the defect, run it and read the failure, then change the code until it passes; when the finding is a vacuous test, the fix is that test, changed until the reported mutation makes it fail. Change nothing else. If a fix would contradict the request, stop and list the conflict as open. Apply a note only when it deletes something this change added without need (dead code, a restating comment, a stray file); report the others instead of widening the change.
7. **Gate again.** `landfall check --base <base>` must exit 0 on the final code.
8. **Second round, only if you fixed a blocking finding.** Relaunch each reviewer whose blocking findings you fixed, with the same prompt plus its earlier blocking findings (location and reproduction, without your commentary) and the paths your fixes touched. Treat what comes back by steps 5 to 7. There is no third round: whatever is still disputed or unfixed goes to the user, with the reviewer's position and yours side by side.

## When the security reviewer may be skipped

Only when the change touches no risk surface: no heading of the `landfall:secure` skill applies to it (code that receives anything from outside the process counts as untrusted input), and it changes no build, pipeline or deployment file. Tests, documentation, renames, styling and pure computation on trusted values qualify. If you hesitate, launch it.

## Report

Give it in your reply, not in a file. If a blocking finding is still open, say so in the first line: the review has not passed.

- **Fixed:** the finding, path:line, and the test that fails without the fix.
- **Declined:** the finding, what you ran, what you observed.
- **Open:** the finding, the reviewer's position, your position, the decision you need.
- Which reviewers ran or were skipped and why, the rounds used, and the last gate result.
