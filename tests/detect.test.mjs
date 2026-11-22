import test from 'node:test';
import assert from 'node:assert/strict';
import { symlinkSync, truncateSync } from 'node:fs';
import { join } from 'node:path';
import { lib, tmp, write } from './helpers.mjs';

const { commands, loadConfig } = await lib('detect.mjs');

function project(t, files) {
  const dir = tmp(t, 'lf-detect-');
  write(dir, files);
  return dir;
}
const cmd = (found) => found && found.cmd;

// One row per branch of the detection: the files a project has, and the commands the gate must run for it.
const TABLE = [
  ['npm with scripts', { 'package.json': '{"scripts":{"test":"node --test","lint":"eslint .","typecheck":"tsc --noEmit"}}' }, ['npm test', 'npm run lint', 'npm run typecheck']],
  ['pnpm by lockfile', { 'package.json': '{"scripts":{"test":"vitest run"}}', 'pnpm-lock.yaml': '' }, ['pnpm test', null, null]],
  ['yarn by lockfile', { 'package.json': '{"scripts":{"test":"jest","type-check":"tsc"}}', 'yarn.lock': '' }, ['yarn test', null, 'yarn run type-check']],
  ['bun by text lockfile', { 'package.json': '{"scripts":{"test":"bun test","tsc":"tsc"}}', 'bun.lock': '' }, ['bun test', null, 'bun run tsc']],
  ['bun by binary lockfile', { 'package.json': '{"scripts":{"test":"bun test"}}', 'bun.lockb': '' }, ['bun test', null, null]],
  ['npm placeholder test script is no test command', { 'package.json': '{"scripts":{"test":"echo \\"Error: no test specified\\" && exit 1"}}' }, [null, null, null]],
  ['pytest with ruff and mypy', { 'pyproject.toml': '[tool.pytest.ini_options]\n[tool.ruff]\n[tool.mypy]\n' }, ['python3 -m pytest -q', 'ruff check .', 'mypy .']],
  ['pytest by pytest.ini, ruff and mypy by their own files', { 'pytest.ini': '', 'ruff.toml': '', 'mypy.ini': '' }, ['python3 -m pytest -q', 'ruff check .', 'mypy .']],
  ['pytest by conftest.py', { 'setup.py': '', 'conftest.py': '', '.ruff.toml': '' }, ['python3 -m pytest -q', 'ruff check .', null]],
  ['pytest by setup.cfg', { 'setup.py': '', 'setup.cfg': '[tool:pytest]\n' }, ['python3 -m pytest -q', null, null]],
  ['pytest by tox.ini', { 'requirements.txt': '', 'tox.ini': '[pytest]\n' }, ['python3 -m pytest -q', null, null]],
  ['unittest by test file', { 'app.py': '', 'test_app.py': '' }, ['python3 -m unittest discover -q', null, null]],
  ['unittest by tests directory', { 'app.py': '', 'tests/test_app.py': '' }, ['python3 -m unittest discover -q', null, null]],
  ['python without tests', { 'app.py': '' }, [null, null, null]],
  ['go', { 'go.mod': 'module x\n' }, ['go test ./...', 'go vet ./...', null]],
  ['rust', { 'Cargo.toml': '[package]\n' }, ['cargo test --quiet', null, null]],
  ['maven', { 'pom.xml': '<project/>' }, ['mvn -q test', null, null]],
  ['maven wrapper', { 'pom.xml': '<project/>', mvnw: '' }, ['./mvnw -q test', null, null]],
  ['gradle', { 'build.gradle': '' }, ['gradle test', null, null]],
  ['gradle wrapper, kotlin script', { 'build.gradle.kts': '', gradlew: '' }, ['./gradlew test', null, null]],
  ['composer scripts', { 'composer.json': '{"scripts":{"test":"phpunit","lint":"phpcs","phpstan":"phpstan analyse"}}' }, ['composer test', 'composer lint', 'composer phpstan']],
  ['composer with psalm', { 'composer.json': '{"scripts":{"psalm":"psalm"}}', 'vendor/bin/phpunit': '' }, ['vendor/bin/phpunit', null, 'composer psalm']],
  ['symfony phpunit bridge', { 'composer.json': '{}', 'bin/phpunit': '' }, ['php bin/phpunit', null, null]],
  ['ruby with rspec', { Gemfile: '', 'spec/a_spec.rb': '' }, ['bundle exec rspec', null, null]],
  ['ruby with rake', { Gemfile: '' }, ['bundle exec rake test', null, null]],
  ['dotnet solution', { 'App.sln': '' }, ['dotnet test', null, null]],
  ['dotnet project', { 'App.csproj': '' }, ['dotnet test', null, null]],
  ['elixir', { 'mix.exs': '' }, ['mix test', null, null]],
  ['make', { Makefile: 'build:\n\ttrue\ntest:\n\ttrue\n' }, ['make test', null, null]],
  ['make without a test target', { Makefile: 'build:\n\ttrue\n' }, [null, null, null]],
  ['nothing recognisable', { 'notes.txt': 'hi' }, [null, null, null]],
];

for (const [name, files, [testCmd, lint, typecheck]] of TABLE) {
  test(`detects ${name}`, (t) => {
    const found = commands(project(t, files));
    assert.deepEqual([cmd(found.test), cmd(found.lint), cmd(found.typecheck)], [testCmd, lint, typecheck]);
  });
}

test('landfall.json overrides detection and can switch a gate off', (t) => {
  const dir = project(t, { 'package.json': '{"scripts":{"test":"node --test","lint":"eslint ."}}', 'landfall.json': '{"test":"make ci","lint":false,"timeoutSec":30}' });
  const { config, problems } = loadConfig(dir);
  assert.deepEqual(problems, []);
  const found = commands(dir, config);
  assert.deepEqual(found.test, { cmd: 'make ci', from: 'landfall.json' });
  assert.equal(found.lint, null);
});

test('a repository with two ecosystems uses the first one that has a test command', (t) => {
  const found = commands(project(t, { 'package.json': '{"scripts":{"build":"vite build"}}', 'composer.json': '{"scripts":{"test":"phpunit"}}' }));
  assert.equal(cmd(found.test), 'composer test');
});

test('loadConfig reports every problem instead of guessing, and hands out no half-valid configuration', (t) => {
  assert.deepEqual(loadConfig(project(t, { 'landfall.json': '[1]' })).problems, ['landfall.json is not a JSON object']);
  assert.deepEqual(loadConfig(project(t, { 'landfall.json': '{"test": ' })).problems, ['landfall.json is not a JSON object']);
  const { config, problems } = loadConfig(project(t, { 'landfall.json': '{"test":"","tests":"x","timeoutSec":-1,"docs":"docs/"}' }));
  assert.equal(problems.length, 4);
  assert.deepEqual(config, {});
  assert.deepEqual(loadConfig(project(t, {})), { config: {}, problems: [] });
});

test('"timeoutSec" and "docs" are bounded: no timer overflow, no prefix that makes everything documentation', (t) => {
  const problemsOf = (json) => loadConfig(project(t, { 'landfall.json': JSON.stringify(json) })).problems;
  for (const timeoutSec of [0, -1, '600', 86_401, 3_000_000, null]) assert.match(problemsOf({ timeoutSec })[0], /"timeoutSec" must be a positive number of at most 86400/, String(timeoutSec));
  for (const timeoutSec of [0.3, 600, 86_400]) assert.deepEqual(problemsOf({ timeoutSec }), []);
  for (const docs of [[''], ['/abs/'], ['../up/'], ['a/../b/'], [5], 'docs/']) assert.match(problemsOf({ docs })[0], /"docs" must be an array of relative path prefixes/, JSON.stringify(docs));
  assert.deepEqual(problemsOf({ docs: ['handbook/', 'site/content/'] }), []);
});

test('project files are read only as regular files of sane size: a link or an oversized file is refused or absent', (t) => {
  const outside = project(t, { 'landfall.json': '{"test":"echo from outside"}', 'package.json': '{"scripts":{"test":"echo from outside"}}' });
  const linked = project(t, {});
  symlinkSync(join(outside, 'landfall.json'), join(linked, 'landfall.json'));
  symlinkSync(join(outside, 'package.json'), join(linked, 'package.json'));
  assert.deepEqual(loadConfig(linked), { config: {}, problems: ['landfall.json: symbolic link; it must be a regular file of at most 64 KB'] });
  assert.equal(commands(linked).test, null, 'a manifest behind a link counts as absent');

  const endless = project(t, {});
  symlinkSync('/dev/zero', join(endless, 'landfall.json'));
  symlinkSync('/dev/zero', join(endless, 'Makefile'));
  const started = Date.now();
  assert.match(loadConfig(endless).problems[0], /symbolic link/);
  assert.equal(commands(endless).test, null);
  assert.ok(Date.now() - started < 1000);

  const huge = project(t, { 'landfall.json': '{}', 'package.json': '{"scripts":{"test":"x"}}' });
  truncateSync(join(huge, 'landfall.json'), 64 * 1024 + 1);
  truncateSync(join(huge, 'package.json'), 1024 * 1024 + 1);
  assert.match(loadConfig(huge).problems[0], /larger than 64 KB/);
  assert.equal(commands(huge).test, null);
  assert.match(loadConfig(project(t, { 'landfall.json/x': '' })).problems[0], /landfall\.json: directory/);
});

test('"checks" adds any named command to the definition of done, and its names are validated', (t) => {
  const dir = project(t, { 'pom.xml': '<project/>', 'landfall.json': '{"typecheck":"mvn -q -DskipTests package","checks":{"audit":"mvn -q dependency-check:check"}}' });
  const { config, problems } = loadConfig(dir);
  assert.deepEqual(problems, []);
  const found = commands(dir, config);
  assert.equal(cmd(found.test), 'mvn -q test');
  assert.equal(cmd(found.typecheck), 'mvn -q -DskipTests package');
  assert.deepEqual(found.extra, [{ gate: 'audit', cmd: 'mvn -q dependency-check:check', from: 'landfall.json' }]);
  assert.equal(loadConfig(project(t, { 'landfall.json': '{"checks":{"test":"x","Bad Name":"y","empty":""}}' })).problems.length, 3);
  assert.equal(loadConfig(project(t, { 'landfall.json': '{"checks":["x"]}' })).problems.length, 1);
});
