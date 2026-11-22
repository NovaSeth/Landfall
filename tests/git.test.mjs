import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { gitIn, lib, makeRepo, write } from './helpers.mjs';

const { repo, treeId, changedPaths, diffLines, resolveBase, EMPTY_TREE } = await lib('git.mjs');

test('repo() is null outside a repository and finds root and git dir inside one', (t) => {
  const dir = makeRepo(t);
  assert.equal(repo('/'), null);
  const r = repo(dir);
  assert.ok(r.root.endsWith(dir.split('/').pop()));
  assert.ok(r.dataDir.endsWith('.git/landfall'));
});

test('treeId names the content: stable when nothing changes, different after an edit', (t) => {
  const dir = makeRepo(t, { 'a.txt': 'one\n' });
  const r = repo(dir);
  const first = treeId(r);
  assert.match(first, /^[0-9a-f]{40}$/);
  assert.equal(treeId(r), first);
  write(dir, { 'a.txt': 'two\n' });
  assert.notEqual(treeId(r), first);
});

test('treeId sees an edit of the same size made right after a commit (the racy-index case)', (t) => {
  const dir = makeRepo(t, { 'a.js': 'exports.sum = (a, b) => a + b;\n' });
  const r = repo(dir);
  let last = treeId(r);
  for (const op of ['-', '*', '/', '%', '+', '-', '*', '/']) {
    write(dir, { 'a.js': `exports.sum = (a, b) => a ${op} b;\n` });
    const now = treeId(r);
    assert.notEqual(now, last, `edit to "${op}" went unnoticed`);
    gitIn(dir, 'commit', '-qam', op);
    last = now;
  }
});

test('treeId is the same before and after committing the same content', (t) => {
  const dir = makeRepo(t, { 'a.txt': 'one\n' });
  const r = repo(dir);
  write(dir, { 'a.txt': 'two\n', 'new.txt': 'untracked\n' });
  const dirty = treeId(r);
  gitIn(dir, 'add', '-A');
  gitIn(dir, 'commit', '-q', '-m', 'second');
  assert.equal(treeId(r), dirty);
});

test('treeId sees untracked files, ignores gitignored ones and leaves the real index alone', (t) => {
  const dir = makeRepo(t, { 'a.txt': 'one\n', '.gitignore': 'build/\n' });
  const r = repo(dir);
  const clean = treeId(r);
  write(dir, { 'build/out.js': 'generated\n' });
  assert.equal(treeId(r), clean, 'an ignored file does not change the state');
  write(dir, { 'b.txt': 'new\n' });
  assert.notEqual(treeId(r), clean, 'an untracked file does');
  assert.match(gitIn(dir, 'status', '--porcelain'), /^\?\? b\.txt$/m, 'the file is still untracked in the user\'s index');
  assert.deepEqual(readdirSync(r.dataDir).filter((f) => f.includes('.tmp')), [], 'no temporary index is left behind');
});

test('changedPaths and diffLines describe the change between a commit and the working tree', (t) => {
  const dir = makeRepo(t, { 'keep.txt': 'same\n', 'edit.txt': 'old line\nstays\n', 'gone.txt': 'bye\n' });
  const r = repo(dir);
  write(dir, { 'edit.txt': 'new line\nstays\n', 'added.txt': 'fresh\n' });
  rmSync(join(dir, 'gone.txt'));
  const base = resolveBase(dir, 'HEAD');
  const tree = treeId(r);
  const changes = changedPaths(dir, base, tree).sort((a, b) => a.path.localeCompare(b.path));
  assert.deepEqual(changes, [{ status: 'A', path: 'added.txt' }, { status: 'M', path: 'edit.txt' }, { status: 'D', path: 'gone.txt' }]);
  const lines = diffLines(dir, base, tree);
  assert.deepEqual(lines.added.find((l) => l.path === 'edit.txt'), { path: 'edit.txt', line: 1, text: 'new line' });
  assert.ok(lines.added.some((l) => l.path === 'added.txt' && l.text === 'fresh'));
  assert.ok(lines.removed.some((l) => l.path === 'edit.txt' && l.text === 'old line'));
  assert.ok(lines.removed.some((l) => l.path === 'gone.txt' && l.text === 'bye'));
});

test('resolveBase accepts commits and tree ids and rejects anything else', (t) => {
  const dir = makeRepo(t);
  const tree = resolveBase(dir, 'HEAD');
  assert.equal(resolveBase(dir, tree), tree);
  assert.equal(resolveBase(dir, tree.slice(0, 12)), tree);
  assert.equal(resolveBase(dir, 'no-such-ref'), null);
  for (const hostile of ['--output=/tmp/x', '-h', 'HEAD --all', 'a\nb', '', null]) assert.equal(resolveBase(dir, hostile), null, String(hostile));
  assert.equal(EMPTY_TREE.length, 40);
  assert.ok(existsSync(join(dir, '.git')));
});
