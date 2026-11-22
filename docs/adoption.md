# Adopting Landfall in a team

Landfall has two parts with different reach. The gate (`landfall check`, `landfall secrets`) is a plain command with an exit code: it needs Node 22 and git, no Claude Code and no model, so it runs the same on a laptop, in a git hook and in CI. The plugin part (rules, skills, reviewers, the Stop reminder) adds convenience inside Claude Code and enforces nothing that the gate does not.

## 1. Before the first session

1. Look for credentials that are already in the repository. The gate reads only what a change adds; `landfall secrets` reads the whole tree and prints locations, never values.

   ```sh
   landfall secrets
   ```

   A repository with credentials in its tree or history should not be opened to any AI tool until they are removed and rotated.

2. Say what "works" means for this repository in `landfall.json`. Detection covers the usual manifests, but a written command is a decision the team can read.
3. Run `landfall check` once and read it. "No test command found" is a fact about the repository, not an error.

## 2. `landfall.json` by example

`test`, `lint` and `typecheck` are the three standard gates; `checks` names any further command. A gate set to `false` is switched off. Commands run from the repository root with a time limit (`timeoutSec`, default 600).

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

GitHub Actions:

```yaml
- uses: actions/checkout@v4
  with: { fetch-depth: 0 }
- uses: actions/setup-node@v4
  with: { node-version: 22 }
- run: npx --yes github:NovaSeth/Landfall check --base "origin/${{ github.base_ref }}" --strict
```

GitLab CI:

```yaml
gate:
  image: node:22
  script:
    - git fetch origin "$CI_MERGE_REQUEST_TARGET_BRANCH_NAME"
    - npx --yes github:NovaSeth/Landfall check --base "origin/$CI_MERGE_REQUEST_TARGET_BRANCH_NAME" --strict
```

Jenkins, on an agent without Node, with no credentials in the job:

```groovy
stage('gate') {
  steps {
    sh 'docker run --rm -v "$PWD":/repo -w /repo node:22 npx --yes github:NovaSeth/Landfall check --base origin/master --strict'
  }
}
```

Start with the job reporting and not blocking. Make it blocking after two weeks without a false failure.

## 5. Other agents

The rules are plain text. `landfall rules` prints them; put the output into `AGENTS.md` or the equivalent file of another tool. The gate does not care which agent, or which person, wrote the change.

## 6. Measuring it

`landfall stats` summarises the gate's own log for one repository: checks run, pass rate, failed checks that a later check turned into a pass, how often a session tried to finish without running the gate, and the median gate time. `--json` gives the same numbers for a weekly report. The log holds times and outcomes only. It has no user field, so it cannot be turned into a per-person measure.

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
