// Which commands prove this project works. Explicit configuration (landfall.json) wins; otherwise the commands are
// detected from the files a project of each ecosystem always has. Nothing here runs anything, and project files are
// read only through readRegular.
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { readRegular } from './files.mjs';

const GATES = ['test', 'lint', 'typecheck'];
const KNOWN_KEYS = new Set([...GATES, 'checks', 'timeoutSec', 'docs']);
const CHECK_NAME = /^[a-z][a-z0-9-]{0,30}$/;
const CONFIG_MAX_BYTES = 64 * 1024;
const MANIFEST_MAX_BYTES = 1024 * 1024;
const TIMEOUT_MAX_SEC = 86_400; // one day; far below the point where a timer overflows and fires at once

// A manifest that is a link, a device or oversized counts as absent.
const readText = (file) => readRegular(file, MANIFEST_MAX_BYTES).text ?? '';
const readJson = (file) => { try { return JSON.parse(readText(file)); } catch { return null; } };
const docPrefix = (d) => typeof d === 'string' && d !== '' && !d.startsWith('/') && !d.split('/').includes('..');

// landfall.json: { "test": "...", "lint": "...", "typecheck": "...", "checks": { "build": "...", "audit": "..." },
// "timeoutSec": 600, "docs": ["handbook/"] }. A gate set to false is switched off. "checks" names any further
// command the project wants in its definition of done. Returns { config, problems }; config is empty when there are problems.
export function loadConfig(root) {
  const read = readRegular(join(root, 'landfall.json'), CONFIG_MAX_BYTES);
  if (read.absent) return { config: {}, problems: [] };
  if (read.refused) return { config: {}, problems: [`landfall.json: ${read.refused}; it must be a regular file of at most ${CONFIG_MAX_BYTES >> 10} KB`] };
  let config = null;
  try { config = JSON.parse(read.text); } catch { /* reported below */ }
  if (config === null || typeof config !== 'object' || Array.isArray(config)) return { config: {}, problems: ['landfall.json is not a JSON object'] };
  const problems = [];
  for (const key of Object.keys(config)) if (!KNOWN_KEYS.has(key)) problems.push(`landfall.json: unknown key "${key}"`);
  for (const gate of GATES) {
    const value = config[gate];
    if (value !== undefined && value !== false && (typeof value !== 'string' || !value.trim())) problems.push(`landfall.json: "${gate}" must be a command string or false`);
  }
  if (config.checks !== undefined) {
    if (config.checks === null || typeof config.checks !== 'object' || Array.isArray(config.checks)) problems.push('landfall.json: "checks" must be an object of name: command');
    else for (const [name, value] of Object.entries(config.checks)) {
      if (!CHECK_NAME.test(name) || GATES.includes(name)) problems.push(`landfall.json: check name "${name}" must be lower-case letters, digits or hyphens, and not test, lint or typecheck`);
      if (typeof value !== 'string' || !value.trim()) problems.push(`landfall.json: check "${name}" must be a command string`);
    }
  }
  if (config.timeoutSec !== undefined && !(Number.isFinite(config.timeoutSec) && config.timeoutSec > 0 && config.timeoutSec <= TIMEOUT_MAX_SEC)) problems.push(`landfall.json: "timeoutSec" must be a positive number of at most ${TIMEOUT_MAX_SEC}`);
  // An empty prefix would make every path documentation, and with it every change skip the commands.
  if (config.docs !== undefined && !(Array.isArray(config.docs) && config.docs.every(docPrefix))) problems.push('landfall.json: "docs" must be an array of relative path prefixes, none empty or holding ".."');
  return { config: problems.length ? {} : config, problems };
}

function node(root) {
  const pkg = readJson(join(root, 'package.json'));
  if (!pkg) return null;
  const scripts = pkg.scripts ?? {};
  const has = (name) => existsSync(join(root, name));
  const pm = has('pnpm-lock.yaml') ? 'pnpm' : has('yarn.lock') ? 'yarn' : has('bun.lock') || has('bun.lockb') ? 'bun' : 'npm';
  const typecheck = ['typecheck', 'type-check', 'tsc'].find((name) => scripts[name]);
  return {
    test: scripts.test && !/no test specified/.test(scripts.test) ? `${pm} test` : null,
    lint: scripts.lint ? `${pm} run lint` : null,
    typecheck: typecheck ? `${pm} run ${typecheck}` : null,
  };
}

function python(root) {
  const has = (name) => existsSync(join(root, name));
  const pyproject = readText(join(root, 'pyproject.toml'));
  const ini = readText(join(root, 'setup.cfg')) + readText(join(root, 'tox.ini'));
  const files = (() => { try { return readdirSync(root); } catch { return []; } })();
  const tests = files.some((f) => /^test_.*\.py$|_test\.py$/.test(f)) || has('tests') || has('test');
  if (!pyproject && !has('setup.py') && !has('requirements.txt') && !has('pytest.ini') && !files.some((f) => f.endsWith('.py'))) return null;
  const pytest = has('pytest.ini') || has('conftest.py') || /\[tool\.pytest/.test(pyproject) || /\[(tool:)?pytest\]/.test(ini);
  return {
    test: pytest ? 'python3 -m pytest -q' : tests ? 'python3 -m unittest discover -q' : null,
    lint: /\[tool\.ruff/.test(pyproject) || has('ruff.toml') || has('.ruff.toml') ? 'ruff check .' : null,
    typecheck: /\[tool\.mypy/.test(pyproject) || has('mypy.ini') ? 'mypy .' : null,
  };
}

function php(root) {
  const composer = readJson(join(root, 'composer.json'));
  if (!composer) return null;
  const scripts = composer.scripts ?? {};
  const has = (name) => existsSync(join(root, name));
  const analyse = ['phpstan', 'analyse', 'analyze', 'stan', 'psalm'].find((name) => scripts[name]);
  return {
    test: scripts.test ? 'composer test' : has('vendor/bin/phpunit') ? 'vendor/bin/phpunit' : has('bin/phpunit') ? 'php bin/phpunit' : null,
    lint: scripts.lint ? 'composer lint' : null,
    typecheck: analyse ? `composer ${analyse}` : null,
  };
}

const marker = (names, commands) => (root) => {
  const files = (() => { try { return readdirSync(root); } catch { return []; } })();
  const hit = names.some((name) => (name.startsWith('*') ? files.some((f) => f.endsWith(name.slice(1))) : files.includes(name)));
  return hit ? commands(root, files) : null;
};

// Order matters only for repositories that hold several ecosystems at the top level: the first one with a test command wins.
// Such repositories should name their commands in landfall.json.
const ECOSYSTEMS = [
  ['node', node],
  ['python', python],
  ['go', marker(['go.mod'], () => ({ test: 'go test ./...', lint: 'go vet ./...', typecheck: null }))],
  ['rust', marker(['Cargo.toml'], () => ({ test: 'cargo test --quiet', lint: null, typecheck: null }))],
  ['maven', marker(['pom.xml'], (root) => ({ test: existsSync(join(root, 'mvnw')) ? './mvnw -q test' : 'mvn -q test', lint: null, typecheck: null }))],
  ['gradle', marker(['build.gradle', 'build.gradle.kts'], (root) => ({ test: existsSync(join(root, 'gradlew')) ? './gradlew test' : 'gradle test', lint: null, typecheck: null }))],
  ['php', php],
  ['ruby', marker(['Gemfile'], (root) => ({ test: existsSync(join(root, 'spec')) ? 'bundle exec rspec' : 'bundle exec rake test', lint: null, typecheck: null }))],
  ['dotnet', marker(['*.sln', '*.csproj'], () => ({ test: 'dotnet test', lint: null, typecheck: null }))],
  ['elixir', marker(['mix.exs'], () => ({ test: 'mix test', lint: null, typecheck: null }))],
  ['make', (root) => (/^test:/m.test(readText(join(root, 'Makefile'))) ? { test: 'make test', lint: null, typecheck: null } : null)],
];

// { test, lint, typecheck }: each { cmd, from } or null. "from" says where the command came from, for the report.
export function commands(root, config = {}) {
  let detected = { test: null, lint: null, typecheck: null };
  let ecosystem = null;
  for (const [name, probe] of ECOSYSTEMS) {
    const found = probe(root);
    if (found && (found.test || !ecosystem)) { detected = found; ecosystem = name; if (found.test) break; }
  }
  const out = {};
  for (const gate of GATES) {
    if (config[gate] === false) out[gate] = null;
    else if (typeof config[gate] === 'string') out[gate] = { cmd: config[gate], from: 'landfall.json' };
    else out[gate] = detected[gate] ? { cmd: detected[gate], from: ecosystem } : null;
  }
  out.extra = Object.entries(config.checks ?? {}).map(([gate, cmd]) => ({ gate, cmd, from: 'landfall.json' }));
  return out;
}
