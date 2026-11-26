// Test helpers: throwaway git repositories, the plugin's modules by absolute path, and the launcher as a process.
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// The machine's git configuration must not decide a result: no global or system file for this process or its children.
process.env.GIT_CONFIG_GLOBAL = '/dev/null';
process.env.GIT_CONFIG_NOSYSTEM = '1';

export const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const PLUGIN = join(REPO_ROOT, 'plugins', 'landfall');
export const BIN = join(PLUGIN, 'bin', 'landfall');
export const lib = (name) => import(join(PLUGIN, 'lib', name));

const GIT = ['-c', 'user.name=test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', '-c', 'init.defaultBranch=main', '-c', 'core.hooksPath=/dev/null'];

export function gitIn(dir, ...args) {
  return execFileSync('git', [...GIT, ...args], { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}

// The commit HEAD names.
export const head = (dir) => gitIn(dir, 'rev-parse', 'HEAD').trim();

export function write(dir, files) {
  for (const [name, content] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, name)), { recursive: true });
    writeFileSync(join(dir, name), content);
  }
}

// An empty directory outside any repository. Removed when the test ends.
export function tmp(t, prefix = 'lf-test-') {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), prefix)));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

// A repository with one commit holding `files` (no commit when `files` is null). Removed when the test ends.
export function makeRepo(t, files = { 'README.md': 'hello\n' }) {
  const dir = tmp(t);
  gitIn(dir, 'init', '-q');
  if (files) {
    write(dir, files);
    gitIn(dir, 'add', '-A');
    gitIn(dir, 'commit', '-q', '-m', 'initial');
  }
  return dir;
}

// The launcher as a user or Claude Code runs it: a process with arguments, stdin, an exit code and two streams.
export function landfall(args, { cwd, input = '', env = {}, timeout = 60_000 } = {}) {
  const out = spawnSync(process.execPath, [BIN, ...args], { cwd, input, encoding: 'utf8', timeout, env: { ...process.env, ...env } });
  return { status: out.status, signal: out.signal, stdout: out.stdout, stderr: out.stderr };
}

// Every file under a directory, for "nothing was written here" assertions.
export const filesUnder = (dir) => readdirSync(dir, { recursive: true, withFileTypes: true }).filter((e) => !e.isDirectory()).map((e) => join(e.parentPath, e.name)).sort();

// What the gate fails on is assembled at run time: no such literal sits in this repository, whose own gate reads its
// tests like any other change. FOCUS is a focused test as one would be written.
export const FOCUS = ['it', 'only'].join('.');
// Credential-shaped strings likewise.
export const AWS_KEY = `AKIA${'Q7'.repeat(8)}`;
export const GITHUB_TOKEN = `ghp_${'a1B2'.repeat(9)}`;

export const NODE_PROJECT = {
  'package.json': '{"name":"sample","private":true,"scripts":{"test":"node --test"}}\n',
  'sum.js': 'exports.sum = (a, b) => a + b;\n',
  'sum.test.js': "const test = require('node:test');\nconst assert = require('node:assert');\nconst { sum } = require('./sum.js');\ntest('adds', () => assert.strictEqual(sum(2, 3), 5));\n",
};
