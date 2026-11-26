# Adopting Landfall in a team

Landfall has two parts with different reach. The gate (`landfall check`, `landfall secrets`) is a plain command with an exit code: it needs Node 22 and git, no Claude Code and no model, so it runs the same on a laptop, in a git hook and in CI. The plugin part (rules, skills, reviewers) adds convenience inside Claude Code and enforces nothing: the rules tell the model to run the gate before it reports the work done, and nothing else makes the model do so. To make the gate binding, run it in CI.

## 1. Before the first session

1. Look for credentials that are already in the repository. The gate reads only what a change adds; `landfall secrets` reads the tracked and untracked files of the working tree and prints locations, never values.

   ```sh
   landfall secrets
   ```

   It reads files of any size, in pieces. It does not read ignored files or the history, does not follow symbolic links, and skips lock files. Its last line says how many files it did not read and why; a `PASS` covers only the files it read. A repository with credentials in its tree or history should not be opened to any AI tool until they are removed and rotated.

2. Say what "works" means for this repository in `landfall.json`. Detection covers the usual manifests, but a written command is a decision the team can read.
3. Run `landfall check` once and read it. "No test command found" is a fact about the repository, not an error.

## 2. `landfall.json` by example

`test`, `lint` and `typecheck` are the three standard gates; `checks` names any further command. A gate set to `false` is switched off. Commands run from the repository root with a time limit each (`timeoutSec`, default 600, at most 86400). At the limit, or when the gate itself is interrupted, the command is killed together with everything it started. `docs` lists path prefixes that count as documentation beside the usual ones (`"docs": ["handbook/"]`); a change that touches only documentation skips the commands. Prose under a test or fixture directory (an expected output, a snapshot) is not documentation. The file must be a regular file of at most 64 KB, not a symbolic link.

A TypeScript front end whose tests read the build:

```json
{
  "typecheck": "npm run typecheck",
  "test": "npm run build && npm test",
  "checks": { "audit": "npm audit --omit=dev --audit-level=high" }
}
```

A legacy Java service with no tests yet. The compile is the only proof available today, and the file says so:

```json
{
  "test": false,
  "typecheck": "mvn -q -DskipTests package"
}
```

A PHP application on an old runtime, checked in its own container so the result does not depend on the developer's machine:

```json
{
  "lint": "docker run --rm -v \"$PWD\":/app -w /app php:7.2-cli sh -c 'find src -name \"*.php\" -print0 | xargs -0 -n1 php -l > /dev/null'",
  "test": "docker run --rm -v \"$PWD\":/app -w /app php:7.2-cli vendor/bin/phpunit",
  "checks": { "composer": "composer validate --no-check-publish" }
}
```

A repository with a back end and a front end:

```json
{
  "test": "composer test && npm test",
  "lint": "composer lint && npm run lint"
}
```

A repository that holds configuration and infrastructure instead of application code. There is no test suite, so each named check asks the tool that will read the file whether it accepts it:

```json
{
  "test": false,
  "checks": {
    "apache": "apachectl -t -f \"$PWD/apache/httpd.conf\"",
    "compose": "docker compose -f compose.yml config -q",
    "units": "systemd-analyze verify units/*.service",
    "sudoers": "visudo -cf sudoers.d/app",
    "shell": "shellcheck scripts/*.sh"
  }
}
```

A check of this kind proves that a file parses, not that the change works. After a deployment, ask the running system (an HTTP request with the expected status, the unit's state, the first real run of the job) instead of trusting the tool's "ok".

## 3. Code without tests

The gate judges the change, not the debt. It compares the change with its base, so a repository that starts with no tests, no linter and old dependencies is not red on day one; what the change adds is held to the full standard.

- Before changing untested code, write a characterisation test that pins what the code does today. That test is the first failing-then-passing evidence the change gets.
- "Code changed and no test changed" is a note on a developer's machine and a failure in CI under `--strict`. Turn `--strict` on per repository when the team is ready, not before.
- A review looks at the change. Weaknesses that were already there are reported separately and do not block it.

## 4. CI

The same command, against the target branch, with notes failing:

```sh
landfall check --base origin/main --strict
```

`--base <branch>` means "what this branch added": the comparison starts at the merge base of that branch and `HEAD`, so commits the target gained after the branch left it are not counted as this change. That needs history: in a shallow clone without the merge base the comparison falls back to the tip of the target branch. The gate also needs to write its private index under `.git/landfall/`, and exits with 2, never with a pass, when git cannot show the change (a missing git, a checkout owned by another user, a read-only `.git`).

`--since <commit>` is the other reading: everything that changed in the working tree since exactly that commit. It is the form the rules give the model when it committed during the work, with the commit it started from: a comparison with `HEAD` would miss what it committed, and a session that rewinds or rewrites history has changed more than its branch added.

Pin what the job runs. Each example names a commit: replace `<commit>` with the full commit id of the release you reviewed (`git ls-remote https://github.com/NovaSeth/Landfall v<the version you reviewed>` prints it). A tag or a branch can be moved after you looked; a commit id cannot. Pin a container image by its digest for the same reason. The gate runs your project's commands, so it needs the project's toolchain beside Node: where a job runs it in a Node image, that fits a Node project.

GitHub Actions:

```yaml
- uses: actions/checkout@v4
  with: { fetch-depth: 0 }
- uses: actions/setup-node@v4
  with: { node-version: 22 }
- run: npx --yes "github:NovaSeth/Landfall#<commit>" check --base "origin/${{ github.base_ref }}" --strict
```

GitLab CI:

```yaml
gate:
  image: node:22@sha256:<digest>
  variables:
    GIT_DEPTH: 0 # full history, so the merge base with the target branch exists
  script:
    - git fetch origin "$CI_MERGE_REQUEST_TARGET_BRANCH_NAME"
    - npx --yes "github:NovaSeth/Landfall#<commit>" check --base "origin/$CI_MERGE_REQUEST_TARGET_BRANCH_NAME" --strict
```

Jenkins, on an agent without Node, with no credentials in the job. The container runs as the agent's user: as root, git would refuse a checkout that belongs to someone else, and the gate would exit with 2. The checkout is mounted writable because the gate keeps its private index in `.git/landfall/` and your commands write their build output.

```groovy
stage('gate') {
  steps {
    sh 'docker run --rm --user "$(id -u):$(id -g)" -e HOME=/tmp -v "$PWD":/repo -w /repo node:22@sha256:<digest> npx --yes "github:NovaSeth/Landfall#<commit>" check --base origin/master --strict'
  }
}
```

Start with the job reporting and not blocking. Make it blocking after two weeks without a false failure.

## 5. Other agents

The rules are plain text. `landfall rules` prints them; put the output into `AGENTS.md` or the equivalent file of another tool. The gate does not care which agent, or which person, wrote the change.

## 6. Measuring it

`landfall stats` summarises the gate's own log for one repository: checks run, pass rate, failed checks that a later check turned into a pass, what the failed checks failed on (tests, lint, type check, diff), the notes raised, and the median gate time. `--json` gives the same numbers for a weekly report. The log is a file in `.git/landfall/` of that working tree; past 512 KB it keeps its newer half. It holds times and outcomes only. It has no user field, so it cannot be turned into a per-person measure.

What to watch in a pilot, in pairs so that speed is never read without quality:

| Question | Number |
|---|---|
| Does work arrive green? | share of changes that pass the gate on the first run |
| Does the gate catch real defects? | failed checks later turned into a pass, and what failed (tests, lint, diff) |
| What does it cost? | median gate time; sessions and spend per merged change |
| Do defects still escape? | defects reported within 14 days of a release, per merged change |
| Is it bypassed? | changes merged without a gate run |

## 7. A pilot that can fail

Decide before the pilot what would end it, and write the thresholds down. For example: the gate is bypassed in more than one change in five; gate time exceeds 15% of hands-on time on small tickets; escaped defects per change are not lower after twenty gated changes; any credential or personal datum appears in a prompt, a log or a fixture. Compare the same people on comparable tickets with and without the plugin in the same weeks, and say so plainly when a difference cannot be told from noise.
