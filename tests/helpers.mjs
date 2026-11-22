// Test helpers: throwaway git repositories and the plugin's modules by absolute path.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const PLUGIN = join(REPO_ROOT, 'plugins', 'landfall');
export const lib = (name) => import(join(PLUGIN, 'lib', name));

const GIT = ['-c', 'user.name=test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', '-c', 'init.defaultBranch=main'];

export function gitIn(dir, ...args) {
  return execFileSync('git', [...GIT, ...args], { cwd: dir, encoding: 'utf8' });
}

export function write(dir, files) {
  for (const [name, content] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, name)), { recursive: true });
    writeFileSync(join(dir, name), content);
  }
}

// A repository with one commit holding `files`. Removed when the test ends.
export function makeRepo(t, files = { 'README.md': 'hello\n' }) {
  const dir = mkdtempSync(join(tmpdir(), 'lf-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  gitIn(dir, 'init', '-q');
  write(dir, files);
  gitIn(dir, 'add', '-A');
  gitIn(dir, 'commit', '-q', '-m', 'initial');
  return dir;
}

export const NODE_PROJECT = {
  'package.json': '{"name":"sample","private":true,"scripts":{"test":"node --test"}}\n',
  'sum.js': 'exports.sum = (a, b) => a + b;\n',
  'sum.test.js': "const test = require('node:test');\nconst assert = require('node:assert');\nconst { sum } = require('./sum.js');\ntest('adds', () => assert.strictEqual(sum(2, 3), 5));\n",
};
