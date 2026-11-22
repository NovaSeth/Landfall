import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { lib, write } from './helpers.mjs';

const { commands, loadConfig } = await lib('detect.mjs');

function project(t, files) {
  const dir = mkdtempSync(join(tmpdir(), 'lf-detect-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  write(dir, files);
  return dir;
}
const cmd = (found) => found && found.cmd;

// One row per ecosystem: the files a project has, and the commands the gate must run for it.
const TABLE = [
  ['npm with scripts', { 'package.json': '{"scripts":{"test":"node --test","lint":"eslint .","typecheck":"tsc --noEmit"}}' }, ['npm test', 'npm run lint', 'npm run typecheck']],
  ['pnpm by lockfile', { 'package.json': '{"scripts":{"test":"vitest run"}}', 'pnpm-lock.yaml': '' }, ['pnpm test', null, null]],
  ['yarn by lockfile', { 'package.json': '{"scripts":{"test":"jest","type-check":"tsc"}}', 'yarn.lock': '' }, ['yarn test', null, 'yarn run type-check']],
  ['npm placeholder test script is no test command', { 'package.json': '{"scripts":{"test":"echo \\"Error: no test specified\\" && exit 1"}}' }, [null, null, null]],
  ['pytest with ruff and mypy', { 'pyproject.toml': '[tool.pytest.ini_options]\n[tool.ruff]\n[tool.mypy]\n' }, ['python3 -m pytest -q', 'ruff check .', 'mypy .']],
  ['unittest', { 'app.py': '', 'test_app.py': '' }, ['python3 -m unittest discover -q', null, null]],
  ['go', { 'go.mod': 'module x\n' }, ['go test ./...', 'go vet ./...', null]],
  ['rust', { 'Cargo.toml': '[package]\n' }, ['cargo test --quiet', null, null]],
  ['maven', { 'pom.xml': '<project/>' }, ['mvn -q test', null, null]],
  ['maven wrapper', { 'pom.xml': '<project/>', mvnw: '' }, ['./mvnw -q test', null, null]],
  ['gradle wrapper', { 'build.gradle.kts': '', gradlew: '' }, ['./gradlew test', null, null]],
  ['composer scripts', { 'composer.json': '{"scripts":{"test":"phpunit","lint":"phpcs","phpstan":"phpstan analyse"}}' }, ['composer test', 'composer lint', 'composer phpstan']],
  ['symfony phpunit bridge', { 'composer.json': '{}', 'bin/phpunit': '' }, ['php bin/phpunit', null, null]],
  ['ruby with rspec', { Gemfile: '', 'spec/a_spec.rb': '' }, ['bundle exec rspec', null, null]],
  ['dotnet', { 'App.sln': '' }, ['dotnet test', null, null]],
  ['make', { Makefile: 'build:\n\ttrue\ntest:\n\ttrue\n' }, ['make test', null, null]],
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

test('loadConfig reports every problem instead of guessing', (t) => {
  assert.deepEqual(loadConfig(project(t, { 'landfall.json': '[1]' })).problems, ['landfall.json is not a JSON object']);
  const { problems } = loadConfig(project(t, { 'landfall.json': '{"test":"","tests":"x","timeoutSec":-1,"docs":"docs/"}' }));
  assert.equal(problems.length, 4);
  assert.deepEqual(loadConfig(project(t, {})), { config: {}, problems: [] });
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
