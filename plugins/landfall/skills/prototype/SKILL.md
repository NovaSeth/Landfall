---
name: prototype
description: Use when a design or decision depends on one question that reading cannot settle (is it fast enough, does the external API behave as documented, do the parts fit) and a short throwaway experiment can answer it.
argument-hint: "[the question]"
---

# Prototype

A prototype answers one question with evidence and is then thrown away. It is not an early version of the feature.

## Before writing code

State three things in the conversation:

1. The question, in one sentence with an observable answer ("Does SQLite full-text search answer in under 100 ms over 1M rows on this machine?"). Two questions are two prototypes. If reading the code or the documentation can answer it, do that instead.
2. The decision it serves: which result keeps the design and which changes it, with the threshold fixed now, before any number exists. If no result would change the decision, do not build the prototype.
3. The box: what you will build and the limit, by default 30 minutes and about 200 lines; note the start time. At the limit, stop and report what is known. "Not answered" is a valid result.

## Building it

- Work in a scratch directory outside the repository, or on a throwaway branch or worktree when the experiment needs the project's code. Never in the production path, so nothing gets imported, shipped or committed by accident.
- Build the least that answers the question. Hard-code whatever the question does not depend on. No tests, polish, configuration or error handling beyond what keeps the measurement honest.
- Keep real whatever the question depends on: a latency question needs realistic data size and the real engine; an integration question needs the real API or its official sandbox, not a mock you wrote. If you had to substitute, the result answers a different question; say which.
- Never fake the measurement or the result: no invented numbers, no output typed by hand, no run reported that did not happen. Where timing varies, run it several times and give the spread.
- Use no real credentials and no personal data: synthetic records, test accounts, sandbox keys read from the environment. Call nothing that charges money or changes production state.

## Reporting

- The answer first: yes, no or not answered, against the threshold fixed earlier.
- The evidence: the command run, the numbers or output, the machine and the data size.
- What was not tried and what the result does not show (concurrency, failure paths, production hardware).
- A recommendation: keep the approach or discard it, and what that changes in the design.

Then delete the scratch code, or say where it is; do not commit it unless asked.

Code worth keeping is rebuilt through `/landfall:build`, tests first, with the prototype open as a reference. A prototype is never promoted by renaming or moving it: it has no tests, no error handling and no review, and none of those is added reliably afterwards.
