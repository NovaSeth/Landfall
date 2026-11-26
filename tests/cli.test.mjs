// The command line as a contract: exit codes, flags and streams of the launcher, one process per call.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { AWS_KEY, BIN, FOCUS, gitIn, landfall, makeRepo, tmp, write } from './helpers.mjs';

const PROJECT = { 'landfall.json': '{"test":"true"}', 'a.js': 'x = 1\n', 'a.test.js': 'test("x", () => {});\n' };
const noGit = { PATH: '/nonexistent' };

test('check: exit 0 on a pass, 1 on a fail, 2 when it could not run; the report goes to stdout, a problem to stderr', (t) => {
  const dir = makeRepo(t, PROJECT);
  write(dir, { 'a.js': 'x = 2\n', 'a.test.js': 'test("y", () => {});\n' });
  const pass = landfall(['check'], { cwd: dir });
  assert.deepEqual([pass.status, pass.stderr], [0, '']);
  assert.match(pass.stdout, /^landfall check\n[\s\S]*^PASS\n$/m);
  write(dir, { 'a.js': `aws = "${AWS_KEY}"\n` });
  const fail = landfall(['check'], { cwd: dir });
  assert.equal(fail.status, 1);
  assert.match(fail.stdout, /^ {2}FAIL {2}a\.js:1: AWS access key id in the change/m);
  assert.ok(!fail.stdout.includes(AWS_KEY));
  write(dir, { 'landfall.json': '{"tests":"true"}' });
  const broken = landfall(['check'], { cwd: dir });
  assert.deepEqual([broken.status, broken.stdout, broken.stderr], [2, '', 'landfall: landfall.json: unknown key "tests"\n']);
});

test('check --strict fails on a note, --base chooses the comparison, --json prints the result, --verbose streams the commands', (t) => {
  const dir = makeRepo(t, { ...PROJECT, 'landfall.json': '{"test":"echo from the test command"}' });
  const start = gitIn(dir, 'rev-parse', 'HEAD').trim();
  write(dir, { 'a.js': 'x = 2 // TODO\n', 'a.test.js': 'test("y", () => {});\n' });
  assert.equal(landfall(['check'], { cwd: dir }).status, 0);
  const strict = landfall(['check', '--strict'], { cwd: dir });
  assert.equal(strict.status, 1);
  assert.match(strict.stdout, /note {2}a\.js:1: unfinished-work marker added[\s\S]*^FAIL$/m);
  gitIn(dir, 'commit', '-qam', 'work');
  assert.match(landfall(['check', '--strict'], { cwd: dir }).stdout, /changes {4}0 {5}file\(s\), \+0 -0 against HEAD\nPASS\n$/);
  const based = landfall(['check', '--strict', '--base', start, '--json'], { cwd: dir });
  assert.equal(based.status, 1);
  const result = JSON.parse(based.stdout);
  assert.deepEqual([result.pass, result.base, result.files, result.findings.map((f) => f.rule)], [false, start, 2, ['todo']]);
  assert.deepEqual(Object.keys(result), ['pass', 'base', 'against', 'gates', 'findings', 'files', 'added', 'removed', 'nested', 'inRepo', 'ms'], 'what --json prints, and no state id');
  const since = JSON.parse(landfall(['check', '--since', start, '--json'], { cwd: dir }).stdout);
  assert.deepEqual([since.pass, since.base, since.files, since.against], [true, start, 2, start]);
  const verbose = landfall(['check', '--verbose'], { cwd: dir });
  assert.match(verbose.stderr, /^from the test command$/m);
  assert.doesNotMatch(landfall(['check'], { cwd: dir }).stderr, /from the test command/);
  const bad = landfall(['check', '--base', 'no-such-branch'], { cwd: dir });
  assert.deepEqual([bad.status, bad.stdout, bad.stderr], [2, '', 'landfall: --base no-such-branch: not a commit or tree in this repository\n']);
});

test('when git is missing or refuses the repository, check is "could not run" (2), under --strict too, never a pass', (t) => {
  const dir = makeRepo(t, PROJECT);
  write(dir, { 'a.test.js': `${FOCUS}("x", () => {});\n` });
  for (const env of [noGit, { GIT_TEST_ASSUME_DIFFERENT_OWNER: '1' }]) {
    const out = landfall(['check', '--strict'], { cwd: dir, env });
    assert.deepEqual([out.status, out.stdout], [2, ''], JSON.stringify(env));
    assert.match(out.stderr, /^landfall: could not inspect the change: git (could not be started|rev-parse failed .*dubious ownership)/);
    assert.equal(out.stderr.trim().split('\n').length, 1, 'one line, no stack trace');
  }
  const stats = landfall(['stats'], { cwd: dir, env: noGit });
  assert.equal(stats.status, 2);
  assert.match(stats.stderr, /^landfall: git could not be started[^\n]*\n$/);
});

test('secrets: exit 0 when nothing is found, 1 when a credential is, 2 outside a repository; --json prints the result', (t) => {
  const dir = makeRepo(t, PROJECT);
  const clean = landfall(['secrets'], { cwd: dir });
  assert.deepEqual([clean.status, clean.stderr], [0, '']);
  assert.match(clean.stdout, /^PASS: no credential in a recognised format in the 3 file\(s\) read\n$/m);
  write(dir, { '.env': `AWS=${AWS_KEY}\npassword=Zx81kqPw77aa\n` });
  const found = landfall(['secrets'], { cwd: dir });
  assert.equal(found.status, 1);
  assert.match(found.stdout, /^ {2}FAIL {2}\.env:1: AWS access key id$/m);
  assert.ok(!found.stdout.includes(AWS_KEY));
  const json = JSON.parse(landfall(['secrets', '--json'], { cwd: dir }).stdout);
  assert.deepEqual([json.files, json.certain, json.possible.map((p) => p.line), json.skipped], [4, [{ path: '.env', line: 1, kind: 'AWS access key id' }], [2], []]);
  const outside = landfall(['secrets'], { cwd: tmp(t) });
  assert.deepEqual([outside.status, outside.stdout, outside.stderr], [2, '', 'landfall secrets: not inside a git repository\n']);
});

test('stats: exit 0 with the numbers of this repository, also from a broken log; 2 outside a repository', (t) => {
  const dir = makeRepo(t, PROJECT);
  assert.deepEqual([landfall(['stats'], { cwd: dir }).status, landfall(['stats'], { cwd: dir }).stdout], [0, 'landfall stats: no checks recorded in this repository yet\n']);
  landfall(['check'], { cwd: dir });
  writeFileSync(join(dir, '.git', 'landfall', 'log.jsonl'), 'null\n[]\nnot json\n{"event":"stop-nudge"}\n', { flag: 'a' });
  const text = landfall(['stats'], { cwd: dir });
  assert.deepEqual([text.status, text.stderr], [0, '']);
  assert.match(text.stdout, /checks run {12}1\n {2}pass rate {13}100%/);
  const json = JSON.parse(landfall(['stats', '--json'], { cwd: dir }).stdout);
  assert.deepEqual([json.checks, json.passed], [1, 1], 'a line of another kind (here one that 3.0.0 wrote) counts for nothing');
  const elsewhere = makeRepo(t, PROJECT);
  assert.equal(JSON.parse(landfall(['stats', '--json'], { cwd: elsewhere }).stdout).checks, 0, 'another repository has its own log');
  const outside = landfall(['stats'], { cwd: tmp(t) });
  assert.deepEqual([outside.status, outside.stderr], [2, 'landfall stats: not inside a git repository\n']);
});

test('unknown commands and options are usage errors with exit code 2; help and rules exit 0', (t) => {
  for (const args of [['nonsense'], ['check', '--no-such-flag'], ['secrets', '--base'], ['stats', 'extra'], ['check', '--base', 'HEAD', '--since', 'HEAD']]) {
    const out = landfall(args, { cwd: tmp(t) });
    assert.equal(out.status, 2, args.join(' '));
    assert.match(out.stderr, /^landfall: /);
    assert.equal(out.stdout, '');
  }
  for (const args of [[], ['--help'], ['help'], ['rules'], ['--version']]) assert.equal(landfall(args).status, 0, args.join(' '));
  const help = landfall(['--help']).stdout;
  for (const promise of ['merge base with HEAD', 'A tree id is used as it is', 'Exit code: 0 pass, 1 fail, 2 could not run', 'Exit code: 0 none found, 1 found, 2 could not run', 'Exit code: 0, or 2 outside a repository', 'everything that changed in the working tree since exactly that commit', 'Ignored files, symbolic links and lock files are not read']) assert.ok(help.includes(promise), promise);
});

test('an interrupted check kills the command it was running and exits with the code of the signal', async (t) => {
  const dir = makeRepo(t, { 'landfall.json': '{"test":"sleep 30 & echo $! > child.pid; wait"}', 'a.js': '1\n', '.gitignore': 'child.pid\n' });
  const pidFile = join(dir, 'child.pid');
  for (const [signal, code] of [['SIGINT', 130], ['SIGTERM', 143], ['SIGHUP', 129]]) {
    const child = spawn(process.execPath, [BIN, 'check'], { cwd: dir, stdio: 'ignore' });
    const ended = new Promise((done) => { child.on('close', (status) => done(status)); });
    for (let i = 0; i < 200 && !(existsSync(pidFile) && readFileSync(pidFile, 'utf8').trim()); i += 1) await new Promise((r) => setTimeout(r, 25));
    const grandchild = Number(readFileSync(pidFile, 'utf8'));
    child.kill(signal);
    assert.equal(await ended, code, signal);
    let alive = true;
    for (let i = 0; i < 40 && alive; i += 1) {
      try { process.kill(grandchild, 0); await new Promise((r) => setTimeout(r, 50)); } catch { alive = false; }
    }
    assert.equal(alive, false, `${signal}: the command's process group is gone`);
    writeFileSync(pidFile, '');
  }
});
