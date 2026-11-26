import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PLUGIN, REPO_ROOT } from './helpers.mjs';

const json = (file) => JSON.parse(readFileSync(file, 'utf8'));
const words = (text) => text.split(/\s+/).filter(Boolean).length;
const frontmatter = (file) => {
  const match = /^---\n([\s\S]*?)\n---\n/.exec(readFileSync(file, 'utf8'));
  assert.ok(match, `${file} has no frontmatter`);
  return Object.fromEntries(match[1].split('\n').filter((l) => /^[\w-]+:/.test(l)).map((l) => [l.slice(0, l.indexOf(':')), l.slice(l.indexOf(':') + 1).trim()]));
};

test('one version everywhere', () => {
  const version = json(join(PLUGIN, '.claude-plugin', 'plugin.json')).version;
  assert.match(version, /^\d+\.\d+\.\d+$/);
  assert.equal(json(join(REPO_ROOT, 'package.json')).version, version);
  const out = spawnSync(process.execPath, [join(PLUGIN, 'bin', 'landfall'), '--version'], { encoding: 'utf8' });
  assert.equal(out.stdout.trim(), version);
});

test('the marketplace lists the plugin from its directory', () => {
  const market = json(join(REPO_ROOT, '.claude-plugin', 'marketplace.json'));
  assert.deepEqual(market.plugins.map((p) => [p.name, p.source]), [['landfall', './plugins/landfall']]);
});

test('the launcher works from a copy outside this repository (as a plugin install is)', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'lf-install-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  cpSync(PLUGIN, join(dir, 'landfall'), { recursive: true });
  // The launcher has no extension: it is a module only because the package.json beside it says so. Node 22.7 and later
  // would guess that from the syntax; the flag takes the guess away, as on Node 22.0.
  assert.equal(json(join(PLUGIN, 'package.json')).type, 'module');
  const run = (args, input) => spawnSync(process.execPath, ['--no-experimental-detect-module', join(dir, 'landfall', 'bin', 'landfall'), ...args], { encoding: 'utf8', input, cwd: dir });
  const out = run(['--help']);
  assert.equal(out.status, 0, out.stderr);
  assert.match(out.stdout, /landfall check/);
  assert.equal(JSON.parse(run(['hook', 'session-start'], '{}').stdout).hookSpecificOutput.hookEventName, 'SessionStart');
  // A damaged install must not stop a session: the hook has nothing to say and still exits 0.
  rmSync(join(dir, 'landfall', 'rules.md'));
  const broken = run(['hook', 'session-start'], '{}');
  assert.deepEqual([broken.status, broken.stdout, broken.stderr], [0, '', '']);
  rmSync(join(dir, 'landfall', 'lib', 'cli.mjs'));
  const gone = run(['hook', 'session-start'], '{}');
  assert.deepEqual([gone.status, gone.stdout, gone.stderr], [0, '', '']);
  const command = run(['check']);
  assert.deepEqual([command.status, command.stdout], [2, '']);
  assert.match(command.stderr, /^landfall: Cannot find module[^\n]*\n$/);
});

test('git is started in one place, and files a project controls are read in one place', () => {
  const lib = join(PLUGIN, 'lib');
  const using = (pattern) => readdirSync(lib).filter((name) => pattern.test(readFileSync(join(lib, name), 'utf8'))).sort();
  assert.deepEqual(using(/node:child_process/), ['check.mjs', 'git.mjs'], 'two modules start processes');
  assert.equal(readFileSync(join(lib, 'git.mjs'), 'utf8').match(/spawn\w*\(/g).join(), 'spawnSync(', 'git is started by git() alone, with its hardening options');
  assert.equal(readFileSync(join(lib, 'check.mjs'), 'utf8').match(/(?:spawn|exec)\w*\([^)]{0,12}/g).join(), "spawn('sh', ['-c',", 'the gate starts the project\'s commands and nothing else');
  assert.deepEqual(using(/readFileSync\(/), ['cli.mjs', 'hooks.mjs'], 'which read the plugin\'s own files only');
  for (const name of ['cli.mjs', 'hooks.mjs']) assert.doesNotMatch(readFileSync(join(lib, name), 'utf8'), /readFileSync\((?!join\((?:ROOT|PLUGIN_ROOT),)/, name);
});

test('the library stays small: at most 1,200 lines', () => {
  const dir = join(PLUGIN, 'lib');
  const lines = readdirSync(dir).filter((f) => f.endsWith('.mjs')).reduce((n, f) => n + readFileSync(join(dir, f), 'utf8').split('\n').length - 1, 0);
  assert.ok(lines <= 1200, `plugins/landfall/lib has ${lines} lines: a new part replaces something (CLAUDE.md, constraint 9)`);
});

test('the always-on text stays small: rules under 190 words, one-sentence descriptions', () => {
  const rules = readFileSync(join(PLUGIN, 'rules.md'), 'utf8');
  assert.ok(words(rules) <= 190, `rules.md has ${words(rules)} words`);
  assert.ok(readFileSync(join(REPO_ROOT, 'README.md'), 'utf8').includes(`the rules enter the context (${words(rules)} words, once)`), 'the README gives the word count of rules.md');
  let alwaysOn = words(rules);
  const skills = readdirSync(join(PLUGIN, 'skills'));
  assert.deepEqual(skills.sort(), ['build', 'design', 'owasp', 'prototype', 'review', 'secure']);
  for (const skill of skills) {
    const meta = frontmatter(join(PLUGIN, 'skills', skill, 'SKILL.md'));
    assert.ok(meta.description && words(meta.description) <= 45, `${skill}: description of ${words(meta.description ?? '')} words`);
    alwaysOn += words(meta.description) + 1;
  }
  const agents = readdirSync(join(PLUGIN, 'agents'));
  assert.deepEqual(agents.sort(), ['code-reviewer.md', 'security-reviewer.md']);
  for (const agent of agents) {
    const meta = frontmatter(join(PLUGIN, 'agents', agent));
    assert.equal(meta.name, agent.replace('.md', ''));
    assert.ok(meta.description && words(meta.description) <= 45, `${agent}: description of ${words(meta.description ?? '')} words`);
    assert.ok(!('permissionMode' in meta) && !('hooks' in meta), `${agent}: fields that plugin agents ignore`);
    alwaysOn += words(meta.description) + 1;
  }
  // Measured with `claude plugin details`: about 600 tokens of listing plus about 270 of rules. The word count is the proxy
  // this test can check without the CLI.
  assert.ok(alwaysOn <= 500, `always-on text is ${alwaysOn} words`);
});

test('every file the plugin text points at exists', () => {
  const files = [join(PLUGIN, 'rules.md'), ...readdirSync(join(PLUGIN, 'skills')).map((s) => join(PLUGIN, 'skills', s, 'SKILL.md')), ...readdirSync(join(PLUGIN, 'agents')).map((a) => join(PLUGIN, 'agents', a))];
  for (const file of files) {
    const text = readFileSync(file, 'utf8');
    for (const [, path] of text.matchAll(/\$\{CLAUDE_PLUGIN_ROOT\}\/([\w./-]+)/g)) assert.ok(existsSync(join(PLUGIN, path)), `${file} points at missing ${path}`);
    // A session cannot read plugin files without asking for permission; reference material is delivered as skills.
    assert.ok(!/\b(?:reference|skills)\/[\w./-]+\.md\b/.test(text), `${file} tells the model to read a plugin file`);
  }
});

test('the plugin text names only commands and skills that exist', () => {
  const texts = [join(PLUGIN, 'rules.md'), ...readdirSync(join(PLUGIN, 'skills')).map((s) => join(PLUGIN, 'skills', s, 'SKILL.md')), ...readdirSync(join(PLUGIN, 'agents')).map((a) => join(PLUGIN, 'agents', a))];
  for (const file of texts) {
    const text = readFileSync(file, 'utf8');
    for (const [, sub] of text.matchAll(/\blandfall (\w+)/g)) assert.ok(['check', 'stats', 'secrets', 'rules'].includes(sub) || !/`landfall \w+/.test(text.slice(text.indexOf(`landfall ${sub}`) - 1)), `${file}: unknown command "landfall ${sub}"`);
    for (const [, name] of text.matchAll(/\blandfall:([a-z]+)\b(?!-)/g)) assert.ok(['design', 'prototype', 'build', 'review', 'secure', 'owasp'].includes(name), `${file}: unknown skill landfall:${name}`);
    for (const [, name] of text.matchAll(/\blandfall:([a-z]+-reviewer)\b/g)) assert.ok(['security-reviewer', 'code-reviewer'].includes(name), `${file}: unknown agent landfall:${name}`);
  }
});

test('the npm package ships the plugin and nothing of the test bench', (t) => {
  const out = spawnSync('npm', ['pack', '--dry-run', '--json'], { cwd: REPO_ROOT, encoding: 'utf8' });
  if (out.status !== 0) return t.skip('npm is not available');
  const files = JSON.parse(out.stdout)[0].files.map((f) => f.path);
  for (const needed of ['plugins/landfall/bin/landfall', 'plugins/landfall/lib/cli.mjs', 'plugins/landfall/rules.md', 'plugins/landfall/hooks/hooks.json', 'plugins/landfall/package.json']) assert.ok(files.includes(needed), needed);
  assert.deepEqual(files.filter((f) => /^(bench|tests|docs)\//.test(f)), []);
});
