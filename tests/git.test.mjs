import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { AWS_KEY, FOCUS, filesUnder, gitIn, lib, makeRepo, tmp, write } from './helpers.mjs';

const { GitError, ID, changedPaths, diffOf, git, headCommit, listFiles, parsePatch, repo, resolveBase, stateOf, withSnapshot } = await lib('git.mjs');

const snapshotTree = (r) => withSnapshot(r, (tree) => tree);
const diffFrom = (dir, base = 'HEAD') => withSnapshot(repo(dir), (tree, run) => diffOf(run, resolveBase(dir, base).from, tree));
// Runs fn with a PATH on which "git" is something else (or nothing).
function withPath(path, fn) {
  const saved = process.env.PATH;
  process.env.PATH = path;
  try { return fn(); } finally { process.env.PATH = saved; }
}

test('repo() is null outside a repository and finds root and git dir inside one', (t) => {
  const dir = makeRepo(t);
  assert.equal(repo(tmp(t)), null);
  const r = repo(dir);
  assert.equal(r.root, dir);
  assert.equal(r.dataDir, join(dir, '.git', 'landfall'));
});

test('git() says why it failed, and repo() throws on anything but "not a repository"', (t) => {
  const dir = makeRepo(t);
  assert.match(git(dir, ['rev-parse', '--verify', 'no-such-ref']).why, /^git rev-parse failed \(exit 128\): fatal: /);
  assert.match(git(dir, ['version'], { deadline: Date.now() - 1 }).why, /no time left/);
  assert.match(git(join(dir, 'missing'), ['version']).why, /could not be started/);
  withPath('/nonexistent', () => {
    assert.match(git(dir, ['version']).why, /could not be started/);
    assert.throws(() => repo(dir), GitError, 'a missing git is not "no repository"');
    assert.equal(stateOf({ root: dir }), null);
  });
  const slow = tmp(t);
  write(slow, { git: '#!/bin/sh\nexec sleep 20\n' });
  chmodSync(join(slow, 'git'), 0o755);
  const started = Date.now();
  withPath(`${slow}:${process.env.PATH}`, () => assert.match(git(dir, ['version'], { timeout: 300 }).why, /did not finish within 1 s/));
  assert.ok(Date.now() - started < 5000, 'the timeout ends the call');
});

test('a tracked directory shaped like a bare repository is not taken for a repository', (t) => {
  const dir = makeRepo(t);
  gitIn(dir, 'init', '-q', '--bare', 'tools/cache');
  assert.throws(() => repo(join(dir, 'tools', 'cache')), /bare repository/);
});

test('the state id is stable when nothing changes and changes on any edit, also one of the same size in the same second', (t) => {
  const dir = makeRepo(t, { 'a.js': 'exports.sum = (a, b) => a + b;\n' });
  const r = repo(dir);
  const second = 1_600_000_000;
  utimesSync(join(dir, 'a.js'), second, second);
  const first = stateOf(r);
  assert.match(first.id, /^[0-9a-f]{64}$/);
  assert.equal(stateOf(r).id, first.id);
  write(dir, { 'a.js': 'exports.sum = (a, b) => a - b;\n' });
  utimesSync(join(dir, 'a.js'), second, second + 0.001);
  assert.notEqual(stateOf(r).id, first.id);
  chmodSync(join(dir, 'a.js'), 0o755);
  utimesSync(join(dir, 'a.js'), second, second);
  assert.notEqual(stateOf(r).id, first.id, 'a mode change counts');
  const before = stateOf(r).id;
  write(dir, { 'a.js': 'exports.sum = (a, b) => a - b - 0;\n' });
  utimesSync(join(dir, 'a.js'), second, second);
  assert.notEqual(stateOf(r).id, before, 'an edit that keeps the modification time is seen through the size');
});

test('the state id is the same before and after committing the same content, a deletion included', (t) => {
  const dir = makeRepo(t, { 'a.txt': 'one\n', 'gone.txt': 'bye\n' });
  const r = repo(dir);
  const clean = stateOf(r).id;
  write(dir, { 'a.txt': 'two\n', 'new.txt': 'untracked\n' });
  rmSync(join(dir, 'gone.txt'));
  const dirty = stateOf(r).id;
  assert.notEqual(dirty, clean);
  gitIn(dir, 'add', '-A');
  gitIn(dir, 'commit', '-q', '-m', 'second');
  assert.equal(stateOf(r).id, dirty);
});

test('the state id sees untracked files, ignores gitignored ones, and writes nothing at all', (t) => {
  const dir = makeRepo(t, { 'a.txt': 'one\n', '.gitignore': 'build/\n' });
  const r = repo(dir);
  const clean = stateOf(r);
  const before = filesUnder(join(dir, '.git'));
  write(dir, { 'build/out.js': 'generated\n' });
  assert.equal(stateOf(r).id, clean.id, 'an ignored file does not change the state');
  write(dir, { '.env.local': `AWS=${AWS_KEY}\n` });
  const now = stateOf(r);
  assert.notEqual(now.id, clean.id, 'an untracked file does');
  assert.deepEqual(listFiles(r).map((f) => f.path), ['.env.local', '.gitignore', 'a.txt']);
  assert.deepEqual(filesUnder(join(dir, '.git')), before, 'no object, no index, no state file');
  assert.match(gitIn(dir, 'status', '--porcelain'), /^\?\? \.env\.local$/m);
});

test('the state id never follows a symbolic link and names repositories nested in this one', (t) => {
  const dir = makeRepo(t, { 'a.txt': 'one\n' });
  const outside = tmp(t);
  write(outside, { 'target.txt': 'x\n' });
  symlinkSync(join(outside, 'target.txt'), join(dir, 'link'));
  const r = repo(dir);
  const first = stateOf(r);
  write(outside, { 'target.txt': 'changed and longer\n' });
  assert.equal(stateOf(r).id, first.id, 'the target of a link is not part of the state');
  assert.deepEqual(first.nested, []);
  gitIn(dir, 'init', '-q', 'vendor/lib');
  assert.deepEqual(stateOf(r).nested, ['vendor/lib/']);
});

test('a snapshot names the content, is the same before and after a commit, and leaves the index and the object store alone', (t) => {
  const dir = makeRepo(t, { 'a.txt': 'one\n', '.gitignore': 'build/\n' });
  const r = repo(dir);
  const clean = snapshotTree(r);
  assert.match(clean, ID);
  write(dir, { 'build/out.js': 'generated\n' });
  assert.equal(snapshotTree(r), clean, 'an ignored file is not content');
  write(dir, { 'a.txt': 'two\n', '.env.local': `AWS=${AWS_KEY}\n` });
  const objects = filesUnder(join(dir, '.git', 'objects'));
  const dirty = snapshotTree(r);
  assert.notEqual(dirty, clean);
  assert.deepEqual(filesUnder(join(dir, '.git', 'objects')), objects, 'the untracked file did not become an object of the repository');
  assert.deepEqual(readdirSync(r.dataDir), [], 'the private index and objects are gone');
  assert.match(gitIn(dir, 'status', '--porcelain'), /^\?\? \.env\.local$/m, 'the file is still untracked in the user\'s index');
  gitIn(dir, 'add', '-A');
  gitIn(dir, 'commit', '-q', '-m', 'second');
  assert.equal(snapshotTree(r), dirty);
});

test('a snapshot sees a same-size edit made in the second the index was written (the racy-index case)', (t) => {
  const dir = makeRepo(t, null);
  gitIn(dir, 'config', 'core.trustctime', 'false'); // the change time cannot be set from a test; in the real race it is the same second too
  const second = new Date('2021-01-01T00:00:00Z');
  write(dir, { 'a.js': 'exports.sum = (a, b) => a + b;\n' });
  utimesSync(join(dir, 'a.js'), second, second);
  gitIn(dir, 'add', '-A');
  gitIn(dir, 'commit', '-qm', 'initial');
  utimesSync(join(dir, '.git', 'index'), second, second);
  const r = repo(dir);
  const before = snapshotTree(r);
  write(dir, { 'a.js': 'exports.sum = (a, b) => a - b;\n' });
  utimesSync(join(dir, 'a.js'), second, second);
  assert.notEqual(snapshotTree(r), before, 'the edit went unnoticed');
});

test('a snapshot that git cannot make throws with git\'s reason and leaves nothing behind', (t) => {
  const dir = makeRepo(t, { 'a.txt': 'one\n' });
  write(dir, { '.gitattributes': 'bad.txt working-tree-encoding=UTF-16\n', 'bad.txt': 'abc' });
  const r = repo(dir);
  assert.throws(() => snapshotTree(r), (error) => error instanceof GitError && /git add failed .*bad\.txt/.test(error.message));
  assert.deepEqual(readdirSync(r.dataDir), []);
});

test('the diff describes the change between a commit and the working tree, with line numbers', (t) => {
  const dir = makeRepo(t, { 'keep.txt': 'same\n', 'edit.txt': 'old line\nstays\nold end\n', 'gone.txt': 'bye\n' });
  write(dir, { 'edit.txt': 'new line\nstays\nnew end\nand more\n', 'added.txt': 'fresh\n', 'empty.txt': '' });
  rmSync(join(dir, 'gone.txt'));
  const { changes, added, removed } = diffFrom(dir);
  assert.deepEqual(changes, [{ status: 'A', path: 'added.txt' }, { status: 'M', path: 'edit.txt' }, { status: 'A', path: 'empty.txt' }, { status: 'D', path: 'gone.txt' }]);
  assert.deepEqual(added, [{ path: 'added.txt', line: 1, text: 'fresh' }, { path: 'edit.txt', line: 1, text: 'new line' }, { path: 'edit.txt', line: 3, text: 'new end' }, { path: 'edit.txt', line: 4, text: 'and more' }]);
  assert.deepEqual(removed, [{ path: 'edit.txt', text: 'old line' }, { path: 'edit.txt', text: 'old end' }, { path: 'gone.txt', text: 'bye' }]);
  assert.deepEqual(withSnapshot(repo(dir), (tree, run) => changedPaths(run, headCommit(dir), tree)), changes);
});

test('content that looks like a diff header is content: "++ /dev/null" and a removed "-- comment" hide nothing', (t) => {
  const dir = makeRepo(t, { 'conf.py': 'x = 1\n', 'total.lua': '-- checks the total\nassert(total == 3)\nreturn total\n' });
  write(dir, { 'conf.py': `x = 1\n++ /dev/null\naws = "${AWS_KEY}"\n--- a/other\n+++ b/other\n@@ -1 +1 @@\nlast = 1\n`, 'total.lua': 'return total\n' });
  const { added, removed } = diffFrom(dir);
  assert.deepEqual(added.map((l) => [l.path, l.line, l.text]), [['conf.py', 2, '++ /dev/null'], ['conf.py', 3, `aws = "${AWS_KEY}"`], ['conf.py', 4, '--- a/other'], ['conf.py', 5, '+++ b/other'], ['conf.py', 6, '@@ -1 +1 @@'], ['conf.py', 7, 'last = 1']]);
  assert.deepEqual(removed, [{ path: 'total.lua', text: '-- checks the total' }, { path: 'total.lua', text: 'assert(total == 3)' }]);
});

test('paths are exact whatever their name and whatever the configuration says about prefixes, order and binary files', (t) => {
  const names = ['src/my file.test.js', `src/za${String.fromCharCode(0x17c, 0xf3, 0x142, 0x107)}.test.js`, 'tab\there.js', 'quote".js', 'z.bin'];
  const dir = makeRepo(t, { 'plain.js': '1\n', 'old.txt': 'a\n' });
  for (const [key, value] of [['diff.noprefix', 'true'], ['diff.mnemonicPrefix', 'true'], ['diff.orderFile', 'order'], ['diff.renames', 'copies'], ['core.quotePath', 'true'], ['color.ui', 'always']]) gitIn(dir, 'config', key, value);
  write(dir, { ...Object.fromEntries(names.map((name) => [name, `${FOCUS}("x", () => {});\n`])), '.gitattributes': '*.bin binary\n*.js -diff\n', order: 'z.bin\n', 'plain.js': '2\n' });
  renameSync(join(dir, 'old.txt'), join(dir, 'new.txt'));
  const { changes, added } = diffFrom(dir);
  for (const name of names) {
    assert.ok(changes.some((c) => c.path === name && c.status === 'A'), name);
    assert.deepEqual(added.filter((l) => l.path === name), [{ path: name, line: 1, text: `${FOCUS}("x", () => {});` }], name);
  }
  assert.deepEqual(added.filter((l) => l.path === 'plain.js'), [{ path: 'plain.js', line: 1, text: '2' }], 'a file marked -diff is still read');
  assert.deepEqual(changes.filter((c) => /\.txt$/.test(c.path)), [{ status: 'A', path: 'new.txt' }, { status: 'D', path: 'old.txt' }], 'a rename is a removal and an addition');
});

test('a change of type is read as the old file removed and the new one added; a patch that does not fit its paths is refused', (t) => {
  const dir = makeRepo(t, { 'a.txt': 'one\n', 'kind.txt': 'a regular file\n' });
  rmSync(join(dir, 'kind.txt'));
  symlinkSync('a.txt', join(dir, 'kind.txt'));
  write(dir, { 'after.js': 'debugger;\n' });
  const { changes, added, removed } = diffFrom(dir);
  assert.deepEqual(changes, [{ status: 'A', path: 'after.js' }, { status: 'T', path: 'kind.txt' }]);
  assert.deepEqual(added, [{ path: 'after.js', line: 1, text: 'debugger;' }, { path: 'kind.txt', line: 1, text: 'a.txt' }]);
  assert.deepEqual(removed, [{ path: 'kind.txt', text: 'a regular file' }]);
  const patch = 'diff --git a/x b/x\n--- a/x\n+++ b/x\n@@ -0,0 +1 @@\n+one\n';
  assert.deepEqual(parsePatch(patch, [{ status: 'M', path: 'x' }]).added, [{ path: 'x', line: 1, text: 'one' }]);
  for (const paths of [[], [{ status: 'M', path: 'x' }, { status: 'M', path: 'y' }]]) assert.throws(() => parsePatch(patch, paths), GitError);
  assert.throws(() => parsePatch('diff --git a/x b/x\n@@ -0,0 +1,3 @@\n+one\n', [{ status: 'M', path: 'x' }]), GitError, 'a hunk shorter than its header says');
});

test('UTF-16 text in a change is readable: the NUL bytes between its characters are dropped', (t) => {
  const dir = makeRepo(t);
  writeFileSync(join(dir, 'settings.env'), Buffer.from(`${String.fromCharCode(0xfeff)}KEY=${AWS_KEY}\r\nNEXT=1\r\n`, 'utf16le')); // with its byte-order mark
  const { added } = diffFrom(dir);
  assert.ok(added.some((l) => l.path === 'settings.env' && l.line === 1 && l.text.includes(`KEY=${AWS_KEY}`)));
});

test('resolveBase: a commit stands for the merge base with HEAD, a tree id is used as it is, anything else is refused', (t) => {
  const dir = makeRepo(t, { 'sum.js': '1\n' });
  const root = headCommit(dir);
  gitIn(dir, 'checkout', '-q', '-b', 'feature');
  write(dir, { 'sum.js': '2\n' });
  gitIn(dir, 'commit', '-qam', 'feature work');
  gitIn(dir, 'checkout', '-q', 'main');
  write(dir, { 'other.js': '3\n' });
  gitIn(dir, 'add', '-A');
  gitIn(dir, 'commit', '-qm', 'main moves on');
  const main = headCommit(dir);
  gitIn(dir, 'checkout', '-q', 'feature');
  assert.deepEqual(resolveBase(dir, 'main'), { from: root, base: root, label: `main (from the merge base ${root.slice(0, 12)})` });
  assert.deepEqual(resolveBase(dir, 'main', true), { from: main, base: main, label: 'main' }, 'exact: the commit itself, whatever HEAD is');
  assert.deepEqual(resolveBase(dir), { from: headCommit(dir), base: headCommit(dir), label: 'HEAD' });
  const tree = gitIn(dir, 'rev-parse', 'main^{tree}').trim();
  assert.deepEqual(resolveBase(dir, tree), { from: tree, base: tree, label: tree });
  assert.equal(resolveBase(dir, tree.slice(0, 12)).from, tree);
  assert.ok(git(dir, ['rev-parse', '--verify', '-q', 'HEAD@{1 hour ago}^{commit}']).ok, 'git itself would take a revision with spaces');
  for (const hostile of ['no-such-ref', '--output=/tmp/x', '-h', 'HEAD --all', 'HEAD@{1 hour ago}', 'a\nb', 'a\tb', '', null, 7]) assert.equal(resolveBase(dir, hostile), null, String(hostile));
});

test('resolveBase: without a commit the base is the empty tree, recorded as "none"; unrelated history starts at the commit itself', (t) => {
  const dir = makeRepo(t, null);
  const empty = gitIn(dir, 'hash-object', '-t', 'tree', '/dev/null').trim();
  assert.equal(headCommit(dir), null);
  assert.deepEqual(resolveBase(dir), { from: empty, base: 'none', label: 'the empty tree' });
  assert.equal(resolveBase(dir, 'main'), null);
  write(dir, { 'a.txt': 'one\n' });
  gitIn(dir, 'add', '-A');
  gitIn(dir, 'commit', '-qm', 'first');
  assert.equal(resolveBase(dir, empty).base, 'none');
  const first = headCommit(dir);
  gitIn(dir, 'checkout', '-q', '--orphan', 'elsewhere');
  gitIn(dir, 'commit', '-qm', 'unrelated');
  assert.deepEqual(resolveBase(dir, 'main'), { from: first, base: first, label: 'main' });
  assert.ok(existsSync(join(dir, '.git')));
});

test('the diff runs no external diff and no text-conversion program, and reads the file as it is', (t) => {
  const dir = makeRepo(t, { 'a.js': 'x = 1\n', '.gitattributes': '*.js diff=conv\n' });
  const marker = join(tmp(t), 'ran');
  const tool = join(tmp(t), 'tool');
  writeFileSync(tool, `#!/bin/sh\ntouch "${marker}"\n`); // prints nothing: as a text conversion it would hide the content
  chmodSync(tool, 0o755);
  write(dir, { 'a.js': `x = 1\nkey = "${AWS_KEY}"\n` });
  // Plain git in this repository does run each of them: without this the test would prove nothing.
  for (const [setting, args] of [['diff.external', ['diff']], ['diff.conv.textconv', ['diff', '--no-ext-diff']]]) {
    gitIn(dir, 'config', setting, tool);
    execFileSync('git', args, { cwd: dir, stdio: 'ignore' });
    assert.ok(existsSync(marker), setting);
    rmSync(marker);
  }
  assert.deepEqual(diffFrom(dir).added.map((l) => l.text), [`key = "${AWS_KEY}"`]);
  assert.ok(!existsSync(marker));
});

test('a revision given to the diff is an object id or nothing: an option in its place is refused', (t) => {
  const dir = makeRepo(t, { 'a.txt': 'one\n' });
  const out = join(tmp(t), 'written');
  for (const call of [changedPaths, diffOf]) {
    assert.throws(() => withSnapshot(repo(dir), (tree, run) => call(run, `--output=${out}`, tree)), /not an object id/);
    assert.throws(() => withSnapshot(repo(dir), (tree, run) => call(run, tree, 'HEAD')), /not an object id/);
  }
  assert.ok(!existsSync(out));
});

test('a snapshot opens nothing that was planted in the data directory, and removes only its own files', (t) => {
  const dir = makeRepo(t, { 'a.txt': 'one\n' });
  const r = repo(dir);
  const victim = join(tmp(t), 'victim');
  writeFileSync(victim, 'precious\n');
  mkdirSync(r.dataDir);
  const planted = ['index', `index.${process.pid}.tmp`, `objects.${process.pid}.tmp`, 'tmp-'];
  for (const name of planted) symlinkSync(victim, join(r.dataDir, name));
  assert.match(snapshotTree(r), ID);
  assert.equal(readFileSync(victim, 'utf8'), 'precious\n');
  assert.deepEqual(readdirSync(r.dataDir).sort(), [...planted].sort());
});

test('the state id gives up when its time runs out in the middle of the files', (t) => {
  const dir = makeRepo(t);
  write(dir, Object.fromEntries(Array.from({ length: 4200 }, (_, i) => [`many/f${i}`, ''])));
  const r = repo(dir);
  assert.match(stateOf(r, { deadline: Date.now() + 60_000 }).id, /^[0-9a-f]{64}$/);
  // Time enough for git to list the files, and none left once the walk has begun.
  let asked = 0;
  const opts = { get deadline() { asked += 1; return asked === 1 ? Date.now() + 60_000 : 0; } };
  assert.equal(stateOf(r, opts), null);
  assert.ok(asked >= 2);
});
