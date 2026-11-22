---
name: design
description: Use when the user asks for a design or architecture, or before building something that spans several changes and could be built in different ways (a new service, data flow or integration); not for a bug fix or a change whose approach is clear.
argument-hint: "[idea or requirement]"
---

# Design

A design is worth its cost when the work spans several changes, crosses a trust boundary, changes stored data or a public interface, or can reasonably be built in more than one way. For a bug fix or one obvious change, say so and go straight to `/landfall:build`.

The output is one page in the conversation, about 60 lines at most. Write a file only when the person asks for one or the project already keeps design documents; then use its location and format.

## Before proposing anything

1. Read the code the design will touch: the nearest existing feature of the same kind, the data model, how requests are authenticated and authorized, how the tests run. Give `path:line` for every claim about the current state.
2. Ask only what the code and the request cannot answer, one question at a time, the one that changes the design most first. Where a sensible default exists, state it instead of asking ("assuming one tenant and under 100k rows; say if not") and go on. When the request was to build the thing, do not stop to ask: take the default and list it under Unknowns.

## The page

These sections, in this order. One that does not apply says why in one line.

**Problem.** Who has it, what they do today and what that costs them, in the person's own words. If you cannot name who has the problem, that is the first question.

**Out of scope.** What a reader would expect and will not get, each with its reason.

**Acceptance criteria.** Numbered, observable statements a test can check: given this input or state, this response or stored result. Include what must be refused (another user's object, malformed or oversized input, a repeated or out-of-order request): nobody states these requirements, and they are the ones generated code misses. Example: "GET /orders/{id} by a user who does not own the order returns 404 and no order data." "Works correctly", "is secure" and "handles errors" are not criteria. These become the first failing tests.

**Data and trust.** What data is read, stored and sent; who may read or change each kind; which of it is personal, secret or worth money; every boundary it crosses (browser to server, service to service, user content into a query, shell command, file path, template or model prompt). Then the threat sketch: what an attacker wants here, the entry points, and the three most plausible abuse cases, each with its control. Candidates: another user's object by ID, replay or double submit, a race on a limit, a skipped step, enumeration, injection through stored content. Each control becomes an acceptance criterion. Section 1 of the `landfall:owasp` skill names the standards for this kind of system: use their category lists in section 2 as the checklist for abuse cases you missed, and cite the IDs as written there.

**Quality attributes.** Only those that constrain the design, with numbers and the source of each number: load, latency, data size, availability, cost ("p95 under 200 ms at 50 requests per second over 1M rows"). A number nobody gave is an assumption and is marked as one; do not invent a target to look thorough.

**Options.** Two or three that a competent engineer would really choose, always including not building it: do less, configure what exists, use the platform or a maintained library. For each: what it costs, what it rules out, how hard it is to reverse. Prefer boring technology and the project's existing conventions; a new dependency, service or pattern needs a reason the existing ones fail. End with one recommendation and its reason.

**First slice.** The thinnest path through every layer the design touches that a test can exercise end to end, and the criteria it proves. If it cannot be built and checked in one sitting, it is not thin enough.

**What would make this fail.** The assumptions the design rests on and how each would show itself as false (a load figure, a third party's behaviour, a migration on live data).

**Unknowns.** Each with the way it gets answered: a question for the person, something to read, or an experiment. An unknown that paper cannot settle (is it fast enough, does the API behave as documented, do the parts fit) goes to `/landfall:prototype` as one question.

## What the page does not contain

- Implementation detail the code will say better: class and function names, file-by-file plans, internal structure. Interfaces that cross a boundary (API shapes, schemas, events) do belong.
- Anything for a need nobody has yet: extension points, configuration, generality, future-proofing.
- Filler: the request restated, general praise of the chosen approach, risks that apply to any project, a diagram that repeats the text, estimates nobody asked for.

## After

When the request was for a design, stop and let the person accept or change it. When the request was to build the thing, state the recommended option and its assumptions and go on in the same turn. Either way `/landfall:build` takes the first slice and writes its acceptance criteria as failing tests.
