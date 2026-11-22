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
  const out = spawnSync(process.execPath, [join(dir, 'landfall', 'bin', 'landfall'), '--help'], { encoding: 'utf8', cwd: dir });
  assert.equal(out.status, 0, out.stderr);
  assert.match(out.stdout, /landfall check/);
  const hook = spawnSync(process.execPath, [join(dir, 'landfall', 'bin', 'landfall'), 'hook', 'session-start'], { encoding: 'utf8', input: '{}', cwd: dir });
  assert.equal(JSON.parse(hook.stdout).hookSpecificOutput.hookEventName, 'SessionStart');
});

test('unknown commands and options are usage errors with exit code 2', () => {
  for (const args of [['nonsense'], ['check', '--no-such-flag']]) {
    const out = spawnSync(process.execPath, [join(PLUGIN, 'bin', 'landfall'), ...args], { encoding: 'utf8' });
    assert.equal(out.status, 2, args.join(' '));
    assert.match(out.stderr, /^landfall: /);
  }
});

test('the always-on text stays small: rules under 190 words, one-sentence descriptions', () => {
  const rules = readFileSync(join(PLUGIN, 'rules.md'), 'utf8');
  assert.ok(words(rules) <= 190, `rules.md has ${words(rules)} words`);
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
