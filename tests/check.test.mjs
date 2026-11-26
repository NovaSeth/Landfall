import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, readFileSync, readdirSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { AWS_KEY, FOCUS, GITHUB_TOKEN, NODE_PROJECT, filesUnder, gitIn, head, lib, makeRepo, tmp, write } from './helpers.mjs';

const { check, render } = await lib('check.mjs');
const { repo } = await lib('git.mjs');
const { readLog } = await lib('store.mjs');

const gate = (result, name) => result.gates.find((g) => g.gate === name);
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const gone = async (pid) => { for (let i = 0; i < 40 && alive(pid); i += 1) await new Promise((r) => setTimeout(r, 50)); return !alive(pid); };
const TRUE = { 'landfall.json': '{"test":"true"}', 'a.js': 'x = 1\n' };
const FAILING = { 'landfall.json': '{"test":"echo RAN; exit 1"}' };

test('passes when the project tests pass, names the base it checked, and leaves only its log behind', async (t) => {
  const dir = makeRepo(t, NODE_PROJECT);
  write(dir, { 'sum.js': 'exports.sum = (a, b) => b + a;\n', '.env.local': 'untracked\n' });
  const objects = filesUnder(join(dir, '.git', 'objects'));
  const result = await check({ cwd: dir });
  assert.equal(result.pass, true);
  assert.equal(gate(result, 'test').status, 'pass');
  assert.equal(gate(result, 'lint').status, 'none');
  const r = repo(dir);
  assert.equal(result.base, head(dir));
  assert.equal(readLog(r.dataDir).at(-1).event, 'check');
  assert.match(render(result), /^ {2}changes {4}2 {5}file\(s\), \+2 -1 against HEAD$/m);
  assert.match(render(result), /^PASS/m);
  assert.deepEqual(readdirSync(r.dataDir), ['log.jsonl'], 'the private index and objects are gone, and no other file is kept');
  assert.deepEqual(filesUnder(join(dir, '.git', 'objects')), objects, 'the repository\'s object store was only read');
});

test('fails when a test fails, shows why, and logs the failure', async (t) => {
  const dir = makeRepo(t, NODE_PROJECT);
  write(dir, { 'sum.js': 'exports.sum = (a, b) => a - b;\n' });
  const result = await check({ cwd: dir });
  assert.equal(result.pass, false);
  assert.equal(gate(result, 'test').status, 'fail');
  assert.match(render(result), /-1 !== 5/);
  assert.match(render(result), /^FAIL$/m);
  assert.deepEqual([readLog(repo(dir).dataDir).at(-1).pass, readLog(repo(dir).dataDir).at(-1).gates.test], [false, 'fail']);
});

test('a documentation-only change skips the commands; a clean tree and a "docs" prefix behave as configured', async (t) => {
  const dir = makeRepo(t, { ...FAILING, 'README.md': 'old\n', 'handbook/intro.html': '<p>old</p>\n' });
  assert.equal(gate(await check({ cwd: dir }), 'test').status, 'fail', 'with nothing changed the commands run');
  write(dir, { 'README.md': 'new\n', 'docs/notes.txt': 'new\n' });
  const result = await check({ cwd: dir });
  assert.equal(gate(result, 'test').status, 'skip');
  assert.equal(result.pass, true);
  assert.match(render(result), /skipped: only documentation changed/);
  write(dir, { 'handbook/intro.html': '<p>new</p>\n' });
  assert.equal(gate(await check({ cwd: dir }), 'test').status, 'fail', 'html is not documentation by itself');
  write(dir, { 'landfall.json': '{"test":"echo RAN; exit 1","docs":["handbook/"]}' });
  gitIn(dir, 'commit', '-qm', 'configure', 'landfall.json');
  assert.equal(gate(await check({ cwd: dir }), 'test').status, 'skip', 'the project says handbook/ is documentation');
});

test('a change to app/authors.py or requirements.txt runs the commands', async (t) => {
  const dir = makeRepo(t, { ...FAILING, 'app/authors.py': 'def authors():\n    return []\n', 'requirements.txt': 'requests==2.32.0\n', 'CMakeLists.txt': 'project(x)\n' });
  for (const [file, content] of [['app/authors.py', 'def authors():\n    return 2 / 0\n'], ['requirements.txt', 'requests==0.0.0\n'], ['CMakeLists.txt', 'project(y)\n']]) {
    gitIn(dir, 'checkout', '-q', '.');
    write(dir, { [file]: content });
    const result = await check({ cwd: dir });
    assert.equal(gate(result, 'test').status, 'fail', file);
    assert.equal(result.pass, false, file);
  }
});

test('a diff finding of level fail fails the gate even when tests pass; notes do not unless --strict', async (t) => {
  const dir = makeRepo(t, NODE_PROJECT);
  write(dir, { 'sum.js': 'exports.sum = (a, b) => a + b; // TODO tidy\n' });
  const noted = await check({ cwd: dir });
  assert.equal(noted.pass, true);
  assert.ok(noted.findings.some((f) => f.rule === 'todo'));
  assert.equal((await check({ cwd: dir, strict: true })).pass, false);
  write(dir, { 'sum.js': `exports.sum = (a, b) => a + b;\nconst t = "${GITHUB_TOKEN}";\n` });
  const leaked = await check({ cwd: dir });
  assert.equal(leaked.pass, false);
  assert.ok(leaked.findings.some((f) => f.rule === 'secret' && f.path === 'sum.js' && f.line === 2));
});

test('an added line "++ /dev/null" does not hide a credential on a later line', async (t) => {
  const dir = makeRepo(t, TRUE);
  write(dir, { 'a.js': `x = 1\n++ /dev/null\naws = "${AWS_KEY}"\n` });
  const result = await check({ cwd: dir });
  assert.equal(result.pass, false);
  assert.deepEqual(result.findings.filter((f) => f.rule === 'secret').map((f) => [f.path, f.line]), [['a.js', 3]]);
});

test('a file marked binary by .gitattributes is still scanned, and so is UTF-16 text', async (t) => {
  const dir = makeRepo(t, { ...TRUE, 'data.snap': 'x\n', '.gitattributes': '*.snap -diff\n' });
  write(dir, { '.gitattributes': '*.snap -diff\na.js binary\n', 'a.js': `x = 1\naws = "${AWS_KEY}"\n`, 'data.snap': `x\ntoken ${GITHUB_TOKEN}\n` });
  writeFileSync(join(dir, 'settings.env'), Buffer.from(`${String.fromCharCode(0xfeff)}KEY=${AWS_KEY}\r\n`, 'utf16le'));
  const result = await check({ cwd: dir });
  assert.deepEqual(result.findings.filter((f) => f.rule === 'secret').map((f) => [f.path, f.line]), [['a.js', 2], ['data.snap', 2], ['settings.env', 1]]);
  assert.equal(result.pass, false);
});

test('rules that depend on the path apply to names with spaces and non-ASCII letters, and under diff.noprefix', async (t) => {
  const odd = `src/${String.fromCharCode(0x17c, 0xf3, 0x142, 0x77)}.js`;
  const dir = makeRepo(t, TRUE);
  gitIn(dir, 'config', 'diff.noprefix', 'true');
  write(dir, { 'spec dir/a.spec.js': `${FOCUS}("x", () => {});\n`, [odd]: 'debugger;\n' });
  const result = await check({ cwd: dir });
  assert.deepEqual(result.findings.map((f) => [f.rule, f.path, f.line]), [['focused-test', 'spec dir/a.spec.js', 1], ['debug-leftover', odd, 1]]);
});

test('--base compares against another commit, so committed work is inspected too', async (t) => {
  const dir = makeRepo(t, NODE_PROJECT);
  const start = head(dir);
  write(dir, { 'sum.js': 'exports.sum = (a, b) => a + b; // FIXME\n' });
  gitIn(dir, 'commit', '-qam', 'work');
  const plain = await check({ cwd: dir });
  assert.deepEqual([plain.findings, plain.base], [[], head(dir)], 'against HEAD there is nothing to inspect');
  const based = await check({ cwd: dir, base: start });
  assert.deepEqual([based.findings.some((f) => f.rule === 'todo'), based.base], [true, start]);
  assert.deepEqual((await check({ cwd: dir, base: 'nope' })).problems, ['--base nope: not a commit or tree in this repository']);
  assert.deepEqual((await check({ cwd: dir, base: '--output=x' })).problems, ['--base --output=x: not a commit or tree in this repository']);
});

test('--base with a branch that is behind its target reports only this branch\'s change', async (t) => {
  const dir = makeRepo(t, { ...TRUE, 'sum.js': 'exports.sum = (a, b) => a + b;\n' });
  gitIn(dir, 'checkout', '-q', '-b', 'feature');
  write(dir, { 'sum.js': 'exports.sum = (a, b) => b + a;\n' });
  gitIn(dir, 'commit', '-qam', 'feature');
  gitIn(dir, 'checkout', '-q', 'main');
  write(dir, { 'test/new.test.js': 'test("x", () => {});\n', 'other.js': '1\n' });
  gitIn(dir, 'add', '-A');
  gitIn(dir, 'commit', '-qm', 'main moves on');
  const main = head(dir);
  gitIn(dir, 'checkout', '-q', 'feature');
  const result = await check({ cwd: dir, base: 'main', strict: true });
  assert.deepEqual([result.files, result.added, result.removed], [1, 1, 1]);
  assert.deepEqual(result.findings.map((f) => f.rule), ['untested-change'], 'no "test file deleted" for a test the target gained');
  assert.notEqual(result.base, main);
  assert.equal(result.base, gitIn(dir, 'merge-base', 'main', 'HEAD').trim(), 'the result names the commit the comparison really started at');
  assert.match(render(result), /against main \(from the merge base [0-9a-f]{12}\)$/m);
});

test('a repository without a commit is compared with the empty tree', async (t) => {
  const dir = makeRepo(t, null);
  write(dir, { ...TRUE, 'b.js': `aws = "${AWS_KEY}"\n` });
  const result = await check({ cwd: dir });
  assert.deepEqual([result.files, result.base, result.pass], [3, 'none', false]);
  assert.ok(result.findings.some((f) => f.rule === 'secret' && f.path === 'b.js'));
});

test('the result describes the tree after the commands ran, files they generate included', async (t) => {
  const dir = makeRepo(t, { 'landfall.json': '{"test":"echo generated > out.log"}', 'a.js': '1\n' });
  const result = await check({ cwd: dir });
  assert.ok(existsSync(join(dir, 'out.log')));
  assert.deepEqual([result.files, result.added], [1, 1]);
});

test('a project without a test command passes with the gap stated, and a broken landfall.json is a problem, not a guess', async (t) => {
  const bare = makeRepo(t, { 'notes.txt': 'x\n' });
  const result = await check({ cwd: bare });
  assert.equal(result.pass, true);
  assert.match(render(result), /no test command found: name one in landfall\.json/);
  assert.ok((await check({ cwd: makeRepo(t, { 'landfall.json': '{"test": 5}' }) })).problems[0].includes('"test" must be a command string or false'));
  const unparseable = await check({ cwd: makeRepo(t, { 'landfall.json': '{"test": ' }) });
  assert.deepEqual(unparseable.problems, ['landfall.json is not a JSON object']);
  assert.equal(render(unparseable), 'landfall: landfall.json is not a JSON object\n');
});

test('landfall.json as a symlink to /dev/zero is refused at once', async (t) => {
  const dir = makeRepo(t, { 'a.js': '1\n' });
  symlinkSync('/dev/zero', join(dir, 'landfall.json'));
  const started = Date.now();
  assert.match((await check({ cwd: dir })).problems[0], /landfall\.json: symbolic link/);
  assert.ok(Date.now() - started < 2000);
});

test('a .gitattributes line that makes git add fail gives "could not inspect", never a pass, and leaves nothing behind', async (t) => {
  const dir = makeRepo(t, TRUE);
  write(dir, { 'a.js': `aws = "${AWS_KEY}"\n`, '.gitattributes': 'bad.txt working-tree-encoding=UTF-16\n', 'bad.txt': 'abc' });
  const result = await check({ cwd: dir });
  assert.equal(result.pass, undefined);
  assert.match(result.problems[0], /^could not inspect the change: git add failed .*bad\.txt/);
  assert.deepEqual(readdirSync(repo(dir).dataDir), [], 'no log line for a check that could not run');
});

test('a file git cannot read, an empty nested repository and a diff above the buffer are "could not inspect" too', async (t) => {
  const unreadable = makeRepo(t, TRUE);
  write(unreadable, { 'a.js': `aws = "${AWS_KEY}"\n`, 'locked.bin': 'x' });
  chmodSync(join(unreadable, 'locked.bin'), 0o000);
  if (process.getuid() !== 0) assert.match((await check({ cwd: unreadable })).problems[0], /could not inspect the change: git add failed/);

  const scratch = makeRepo(t, TRUE);
  gitIn(scratch, 'init', '-q', 'scratch');
  assert.match((await check({ cwd: scratch })).problems[0], /could not inspect the change: git add failed .*scratch/);

  const big = makeRepo(t, TRUE);
  write(big, { 'a.js': `aws = "${AWS_KEY}"\n`, 'big.csv': `${'a'.repeat(127)}\n`.repeat(530_000) });
  assert.deepEqual((await check({ cwd: big })).problems, ['could not inspect the change: git diff printed more than 64 MB']);
  assert.deepEqual(readdirSync(repo(big).dataDir), [], 'the commands ran, and still no log line: the check did not finish');
});

test('a git directory that cannot be written is "could not inspect", not a crash', async (t) => {
  const dir = makeRepo(t, TRUE);
  if (process.getuid() === 0) return t.skip('root writes anywhere');
  chmodSync(join(dir, '.git'), 0o555);
  try {
    assert.match((await check({ cwd: dir })).problems[0], /^could not inspect the change: cannot write to .*landfall/);
  } finally {
    chmodSync(join(dir, '.git'), 0o755);
  }
});

test('a symbolic link planted as <git-dir>/landfall is refused: nothing is written or removed where it points', async (t) => {
  const dir = makeRepo(t, TRUE);
  const outside = tmp(t);
  write(outside, { 'tmp-Old123/index': 'x' });
  utimesSync(join(outside, 'tmp-Old123'), 1_600_000_000, 1_600_000_000); // a leftover by its name and age
  symlinkSync(outside, join(dir, '.git', 'landfall'));
  write(dir, { 'a.js': 'x = 2\n' });
  assert.match((await check({ cwd: dir })).problems[0], /^could not inspect the change: cannot write to .*landfall/);
  assert.deepEqual(filesUnder(outside), [join(outside, 'tmp-Old123', 'index')]);
});

test('a check first removes what a killed check and 3.0.0 left in its data directory, once untouched for a day', async (t) => {
  const dir = makeRepo(t, TRUE);
  const { dataDir } = repo(dir);
  write(dataDir, { 'tmp-Kill3d/index': 'x', 'tmp-Kill3d/objects/ab/cdef': 'x', 'check.json': '{}', 'session-1.json': '{}', 'log.jsonl.99.tmp': '', 'tmp-Fresh1/index': '' });
  const old = (Date.now() - 25 * 3600 * 1000) / 1000;
  for (const name of ['tmp-Kill3d', 'check.json', 'session-1.json', 'log.jsonl.99.tmp']) utimesSync(join(dataDir, name), old, old);
  assert.equal((await check({ cwd: dir })).pass, true);
  assert.deepEqual(readdirSync(dataDir).sort(), ['log.jsonl', 'tmp-Fresh1'], 'a fresh one may belong to a check running beside this one');
});

test('repositories nested in this one are named as not inspected', async (t) => {
  const dir = makeRepo(t, TRUE);
  const inner = join(dir, 'vendor', 'lib');
  gitIn(dir, 'init', '-q', inner);
  write(inner, { 'x.js': `aws = "${AWS_KEY}"\n` });
  gitIn(inner, 'add', '-A');
  gitIn(inner, 'commit', '-qm', 'inner');
  const result = await check({ cwd: dir });
  assert.deepEqual(result.nested, ['vendor/lib/']);
  assert.match(render(result), /^ {2}nested {5}1 {5}repositories inside this one were not inspected \(run landfall check in each\): vendor\/lib\/$/m);
  assert.doesNotMatch(render(await check({ cwd: inner })), /nested/);
});

test('a command that runs past the timeout is killed with everything it started, and counted as a failure', async (t) => {
  const dir = makeRepo(t, { 'landfall.json': '{"test":"sleep 30 & echo $! > child.pid; wait","timeoutSec":0.3}', 'a.js': '1\n', '.gitignore': 'child.pid\n' });
  const started = Date.now();
  const result = await check({ cwd: dir });
  assert.equal(gate(result, 'test').status, 'fail');
  assert.equal(gate(result, 'test').timedOut, true);
  assert.ok(Date.now() - started < 2000, `took ${Date.now() - started} ms`);
  assert.match(render(result), /TIMED OUT/);
  assert.ok(await gone(Number(readFileSync(join(dir, 'child.pid'), 'utf8'))), 'the grandchild is gone');
});

test('a command that exits and leaves a background process holding its output is judged by its exit, promptly', async (t) => {
  const dir = makeRepo(t, { 'landfall.json': '{"test":"sleep 30 & echo $! > child.pid; echo tests passed","timeoutSec":20}', 'a.js': '1\n', '.gitignore': 'child.pid\n' });
  const result = await check({ cwd: dir });
  process.kill(Number(readFileSync(join(dir, 'child.pid'), 'utf8'))); // it outlived the command, as intended; end it here
  assert.equal(gate(result, 'test').status, 'pass');
  assert.equal(gate(result, 'test').timedOut, false);
  assert.ok(gate(result, 'test').ms < 5000, `took ${gate(result, 'test').ms} ms`);
});

test('outside a git repository the commands still run and the diff is reported as not inspected', async (t) => {
  const dir = tmp(t, 'lf-nogit-');
  write(dir, { 'landfall.json': '{"test":"true"}' });
  const result = await check({ cwd: dir });
  assert.equal(result.pass, true);
  assert.equal(result.inRepo, false);
  assert.match(render(result), /not a git repository/);
});

test('named checks from landfall.json run after the three gates and fail the gate when they fail', async (t) => {
  const dir = makeRepo(t, { ...NODE_PROJECT, 'landfall.json': '{"checks":{"build":"true","audit":"echo vulnerable dependency; exit 1"}}' });
  write(dir, { 'sum.js': 'exports.sum = (a, b) => b + a;\n' });
  const result = await check({ cwd: dir });
  assert.deepEqual(result.gates.map((g) => [g.gate, g.status]), [['test', 'pass'], ['lint', 'none'], ['typecheck', 'none'], ['build', 'pass'], ['audit', 'fail']]);
  assert.equal(result.pass, false);
  assert.match(render(result), /audit\s+fail\s+echo vulnerable dependency/);
});

test('a change limited to a fixture or a snapshot of the tests runs the commands', async (t) => {
  const files = ['tests/fixtures/expected.txt', 'tests/__snapshots__/render.md', 'src/render/testdata/page.md'];
  const dir = makeRepo(t, { ...FAILING, ...Object.fromEntries(files.map((f) => [f, 'old\n'])) });
  for (const file of files) {
    gitIn(dir, 'checkout', '-q', '.');
    write(dir, { [file]: 'new\n' });
    assert.equal(gate(await check({ cwd: dir }), 'test').status, 'fail', file);
  }
});

test('--since starts at exactly the named commit, and the result says so; a name that is no commit is a problem', async (t) => {
  const dir = makeRepo(t, TRUE);
  const first = head(dir);
  write(dir, { 'a.js': 'x = 2\n' });
  gitIn(dir, 'commit', '-qam', 'second');
  const second = head(dir);
  gitIn(dir, 'reset', '-q', '--hard', first);
  const result = await check({ cwd: dir, since: gitIn(dir, 'rev-parse', 'HEAD@{1}').trim() });
  assert.deepEqual([result.files, result.base], [1, second], 'the rewind is the change');
  assert.deepEqual((await check({ cwd: dir, since: 'no-such-ref' })).problems, ['--since no-such-ref: not a commit or tree in this repository']);
});

test('after a rewind, --base sees only what the branch added and --since everything since the commit, commands included', async (t) => {
  const dir = makeRepo(t, { 'landfall.json': '{"test":"exit 1"}', 'a.js': 'x = 1\n' });
  write(dir, { 'a.js': 'x = 2\n', 'a.test.js': 'test("x", () => {});\n' });
  gitIn(dir, 'add', '-A');
  gitIn(dir, 'commit', '-qm', 'work');
  const start = head(dir);
  gitIn(dir, 'reset', '-q', '--hard', 'HEAD~1');
  write(dir, { 'NOTES.md': 'notes\n' });
  // As "what this branch added" the change is one document: HEAD is the merge base, and the rewind is invisible.
  const branch = await check({ cwd: dir, base: start });
  assert.deepEqual([branch.pass, gate(branch, 'test').status, branch.files], [true, 'skip', 1]);
  const since = await check({ cwd: dir, since: start });
  assert.deepEqual([since.pass, gate(since, 'test').status, since.files], [false, 'fail', 3], 'the reverted code and the deleted test are the change: the commands ran');
});

test('a repository-supplied fsmonitor command or git hook is not run by the gate', async (t) => {
  const dir = makeRepo(t, TRUE);
  const marker = join(tmp(t), 'ran');
  write(dir, { '.git/planted-hooks/post-index-change': `#!/bin/sh\ntouch "${marker}"\n` });
  chmodSync(join(dir, '.git/planted-hooks/post-index-change'), 0o755);
  gitIn(dir, 'config', 'core.fsmonitor', `touch "${marker}"; false`);
  // Plain git in this repository does run them: without this the test would prove nothing.
  execFileSync('git', ['status'], { cwd: dir, stdio: 'ignore' });
  assert.ok(existsSync(marker), 'fsmonitor');
  rmSync(marker);
  gitIn(dir, 'config', 'core.hooksPath', '.git/planted-hooks');
  write(dir, { 'b.js': '1\n' });
  execFileSync('git', ['-c', 'core.fsmonitor=false', 'add', '-A'], { cwd: dir, stdio: 'ignore' });
  assert.ok(existsSync(marker), 'post-index-change');
  rmSync(marker);
  write(dir, { 'a.js': 'x = 2\n' });
  assert.equal((await check({ cwd: dir })).pass, true);
  assert.ok(!existsSync(marker), 'nothing the repository configured was run');
});

test('commands run with CI set, unless the caller chose a value', async (t) => {
  const dir = makeRepo(t, { 'landfall.json': '{"test":"test \\"$CI\\" = true"}' });
  const saved = process.env.CI;
  t.after(() => { if (saved === undefined) delete process.env.CI; else process.env.CI = saved; });
  delete process.env.CI;
  assert.equal(gate(await check({ cwd: dir }), 'test').status, 'pass');
  process.env.CI = '1';
  assert.equal(gate(await check({ cwd: dir }), 'test').status, 'fail', 'a value the caller chose is kept');
});

test('a file name that holds terminal control sequences is printed escaped', async (t) => {
  const dir = makeRepo(t, TRUE);
  write(dir, { 'x\x1b[1A\x1b[2K\rPASS: clean.js': `aws = "${AWS_KEY}"\n` });
  const text = render(await check({ cwd: dir }));
  assert.ok(!/[\0-\x09\x0b-\x1f\x7f-\x9f]/.test(text), 'no control character but the line break');
  assert.match(text, /^ {2}FAIL {2}x\\x1b\[1A\\x1b\[2K\\x0dPASS: clean\.js:1: /m);
  assert.match(text, /^FAIL$/m);
});
