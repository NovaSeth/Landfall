import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { chmodSync, existsSync, readFileSync, readdirSync, renameSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { AWS_KEY, BIN, FOCUS, NODE_PROJECT, PLUGIN, filesUnder, gitIn, landfall, lib, makeRepo, tmp, write } from './helpers.mjs';

const { recordSession, sessionRules, stop, rules } = await lib('hooks.mjs');
const { check } = await lib('check.mjs');
const { headCommit, repo, stateOf } = await lib('git.mjs');
const { readJson, readLog, receiptFile, sessionFile } = await lib('store.mjs');

const session = (dir, extra = {}) => ({ session_id: 'session-1', cwd: dir, ...extra });
const record = (dir) => readJson(sessionFile(repo(dir).dataDir, 'session-1'));
const TRUE = { 'landfall.json': '{"test":"true"}', 'a.js': 'x = 1\n', 'README.md': 'a\n' };
// An edit made a moment after the session started. The hooks tell a same-size edit by its modification time; in a
// real session seconds pass, here the next line follows at once and a file system may stamp both alike, so the time is set.
function editLater(dir, files) {
  write(dir, files);
  for (const name of Object.keys(files)) utimesSync(join(dir, name), Date.now() / 1000 + 3, Date.now() / 1000 + 3);
}
// A directory to put first on PATH, in which "git" never answers.
function slowGit(t) {
  const dir = tmp(t, 'lf-slowgit-');
  write(dir, { git: '#!/bin/sh\nexec sleep 30\n' });
  chmodSync(join(dir, 'git'), 0o755);
  return `${dir}:${process.env.PATH}`;
}

test('SessionStart delivers the rules, then records where the session starts, once', (t) => {
  const dir = makeRepo(t, NODE_PROJECT);
  assert.deepEqual(sessionRules(), { hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: rules() } });
  recordSession(session(dir));
  const first = record(dir);
  assert.deepEqual(Object.keys(first), ['state', 'code', 'head', 'at']);
  assert.deepEqual([first.state, first.code, first.head], [stateOf(repo(dir)).id, stateOf(repo(dir)).code, headCommit(dir)]);
  write(dir, { 'sum.js': 'exports.sum = () => 0;\n' });
  recordSession(session(dir, { source: 'resume' }));
  assert.deepEqual(record(dir), first, 'a resumed session keeps its original record');
  assert.deepEqual(readdirSync(repo(dir).dataDir), ['session-session-1.json']);
});

test('SessionStart removes session records that nobody touched for two weeks', (t) => {
  const dir = makeRepo(t, TRUE);
  recordSession(session(dir));
  const old = sessionFile(repo(dir).dataDir, 'long-gone');
  writeFileSync(old, '{}');
  const past = Date.now() / 1000 - 15 * 24 * 3600;
  utimesSync(old, past, past);
  recordSession(session(dir, { source: 'resume' }));
  assert.deepEqual(readdirSync(repo(dir).dataDir), ['session-session-1.json']);
});

test('SessionStart records nothing outside a repository or on malformed input, and does not fail', (t) => {
  const dir = makeRepo(t);
  for (const input of [null, {}, { cwd: tmp(t), session_id: 's' }, { cwd: 42, session_id: {} }, 'text', { cwd: dir }, { cwd: dir, session_id: '' }, { cwd: dir, session_id: ['s'] }, { cwd: '/nonexistent/dir', session_id: 's' }]) {
    assert.equal(recordSession(input), undefined);
  }
  assert.ok(!existsSync(repo(dir).dataDir));
});

test('neither hook writes an object, an index or a file in the working tree', (t) => {
  const dir = makeRepo(t, TRUE);
  write(dir, { '.env.local': `AWS=${AWS_KEY}\n` });
  const before = filesUnder(dir);
  recordSession(session(dir));
  write(dir, { 'a.js': 'x = 2\n' });
  assert.equal(stop(session(dir)).decision, 'block');
  assert.deepEqual(filesUnder(dir), [...before, join(dir, '.git/landfall/log.jsonl'), join(dir, '.git/landfall/session-session-1.json')].sort());
});

test('Stop allows when nothing changed, when only documentation changed, and when the session is unknown', (t) => {
  const dir = makeRepo(t, { ...NODE_PROJECT, 'README.md': 'a\n', 'handbook/intro.html': 'a\n' });
  assert.equal(stop(session(dir)), null, 'unknown session');
  recordSession(session(dir));
  assert.equal(stop(session(dir)), null, 'nothing changed');
  editLater(dir, { 'README.md': 'b\n', 'docs/notes.md': 'c\n' });
  assert.equal(stop(session(dir)), null, 'documentation only');
  rmSync(join(dir, 'README.md'));
  renameSync(join(dir, 'docs/notes.md'), join(dir, 'docs/renamed.md'));
  assert.equal(stop(session(dir)), null, 'a deleted and a renamed document are documentation only too');
  write(dir, { 'handbook/intro.html': 'b\n' });
  assert.equal(stop(session(dir)).decision, 'block', 'html is not documentation by itself');
  const configured = makeRepo(t, { 'landfall.json': '{"docs":["handbook/"]}', 'handbook/intro.html': 'a\n' });
  recordSession(session(configured));
  editLater(configured, { 'handbook/intro.html': 'b\n' });
  assert.equal(stop(session(configured)), null, 'unless the project says handbook/ is documentation');
});

test('Stop asks for the gate when anything but documentation was deleted, renamed or changed, also beside a documentation edit', (t) => {
  const cases = {
    'a deletion alone': (dir) => rmSync(join(dir, 'old.js')),
    'a deletion beside a documentation edit': (dir) => { rmSync(join(dir, 'old.js')); write(dir, { 'README.md': 'b\n' }); },
    'a rename that keeps the modification time': (dir) => { renameSync(join(dir, 'old.js'), join(dir, 'new.js')); write(dir, { 'README.md': 'b\n' }); },
    'an edit stamped with an old time': (dir) => { write(dir, { 'README.md': 'b\n', 'old.js': 'changed\n' }); utimesSync(join(dir, 'old.js'), 1_600_000_000, 1_600_000_000); },
    'code named like documentation': (dir) => write(dir, { 'README.md': 'b\n', 'app/authors.py': 'def authors(): return []\n' }),
    'the configuration itself': (dir) => write(dir, { 'README.md': 'b\n', 'landfall.json': '{"test":"true","docs":[""]}' }),
  };
  for (const [name, change] of Object.entries(cases)) {
    const dir = makeRepo(t, { ...TRUE, 'old.js': 'x\n' });
    recordSession(session(dir));
    change(dir);
    assert.equal(stop(session(dir))?.decision, 'block', name);
  }
});

test('Stop blocks once when code changed and the gate has not run on it, then allows after the gate', async (t) => {
  const dir = makeRepo(t, NODE_PROJECT);
  recordSession(session(dir));
  write(dir, { 'sum.js': 'exports.sum = (a, b) => b + a;\n' });
  const blocked = stop(session(dir));
  assert.equal(blocked.decision, 'block');
  assert.ok(blocked.reason.includes(`Run \`landfall check --since ${headCommit(dir)}\` now and read its output.`));
  assert.match(blocked.reason, /Fix what this session broke.*did not touch: report it instead/);
  assert.equal(stop(session(dir, { stop_hook_active: true })), null, 'never blocks twice in a row');
  assert.equal(readLog(repo(dir).dataDir).filter((e) => e.event === 'stop-nudge').length, 1);
  await check({ cwd: dir });
  assert.equal(stop(session(dir)), null, 'the gate ran on exactly this state');
  write(dir, { 'sum.js': 'exports.sum = (a, b) => a + b + 0;\n' });
  assert.equal(stop(session(dir)).decision, 'block', 'an edit after the gate needs the gate again');
});

test('a session that commits and then runs plain "landfall check" is still reminded once', async (t) => {
  const dir = makeRepo(t, TRUE);
  recordSession(session(dir));
  const start = headCommit(dir);
  write(dir, { 'a.js': `x = 1\naws = "${AWS_KEY}"\n`, 'a.test.js': `${FOCUS}("x", () => {});\n` });
  gitIn(dir, 'add', '-A');
  gitIn(dir, 'commit', '-qm', 'work');
  const plain = await check({ cwd: dir });
  assert.deepEqual([plain.pass, plain.files], [true, 0], 'against the new HEAD there is nothing to see');
  const blocked = stop(session(dir));
  assert.equal(blocked.decision, 'block', 'that check did not cover what the session did');
  assert.ok(blocked.reason.includes(`landfall check --since ${start}`));
  assert.equal(stop(session(dir, { stop_hook_active: true })), null);
  const full = await check({ cwd: dir, since: start });
  assert.deepEqual(full.findings.filter((f) => f.level === 'fail').map((f) => f.rule).sort(), ['focused-test', 'secret']);
  assert.match(stop(session(dir)).systemMessage, /failed/, 'the gate ran from the session\'s start: no block, the failure is shown');
});

test('a session that starts without a commit is asked for a check against nothing, also after its first commit', async (t) => {
  const dir = makeRepo(t, null);
  write(dir, TRUE);
  recordSession(session(dir));
  assert.equal(record(dir).head, null);
  write(dir, { 'b.js': 'y = 1\n' });
  assert.match(stop(session(dir)).reason, /Run `landfall check` now/);
  await check({ cwd: dir });
  assert.equal(stop(session(dir)), null);
  gitIn(dir, 'add', '-A');
  gitIn(dir, 'commit', '-qm', 'first');
  assert.equal(stop(session(dir)), null, 'committing the same content changes nothing');
  write(dir, { 'b.js': 'y = 2\n' });
  await check({ cwd: dir });
  const empty = gitIn(dir, 'hash-object', '-t', 'tree', '/dev/null').trim();
  assert.ok(stop(session(dir)).reason.includes(`Run \`landfall check --since ${empty}\` now`), 'plain check now starts at the first commit');
  await check({ cwd: dir, since: empty });
  assert.equal(stop(session(dir)), null);
});

test('a session that rewinds history is asked for everything since its start, and no other comparison covers it', async (t) => {
  const dir = makeRepo(t, { 'landfall.json': '{"test":"exit 1"}', 'a.js': 'x = 1\n' });
  write(dir, { 'a.js': 'x = 2\n', 'a.test.js': 'test("x", () => {});\n' });
  gitIn(dir, 'add', '-A');
  gitIn(dir, 'commit', '-qm', 'work');
  const start = headCommit(dir);
  recordSession(session(dir));
  gitIn(dir, 'reset', '-q', '--hard', 'HEAD~1');
  write(dir, { 'NOTES.md': 'notes\n' });
  assert.ok(stop(session(dir)).reason.includes(`Run \`landfall check --since ${start}\` now`));
  // As "what this branch added" the change is one document: HEAD is the merge base, and the rewind is invisible.
  const branch = await check({ cwd: dir, base: start });
  assert.deepEqual([branch.pass, branch.gates[0].status, branch.files], [true, 'skip', 1]);
  assert.equal(stop(session(dir)).decision, 'block', 'a comparison that started elsewhere does not cover the session');
  const since = await check({ cwd: dir, since: start });
  assert.deepEqual([since.pass, since.gates[0].status, since.files], [false, 'fail', 3], 'the reverted code and the deleted test are the change: the commands ran');
  assert.match(stop(session(dir)).systemMessage, /failed/);
});

test('Stop does not block after a failed gate, but tells the person the work is not done', async (t) => {
  const dir = makeRepo(t, NODE_PROJECT);
  recordSession(session(dir));
  write(dir, { 'sum.js': 'exports.sum = (a, b) => a - b;\n' });
  assert.equal((await check({ cwd: dir })).pass, false);
  const out = stop(session(dir));
  assert.equal(out.decision, undefined);
  assert.match(out.systemMessage, /failed/);
});

test('Stop allows on anything unexpected', (t) => {
  const dir = makeRepo(t);
  for (const input of [null, undefined, {}, 'x', { cwd: '/nonexistent/dir', session_id: 's' }, { cwd: tmp(t), session_id: 's' }, { session_id: 's' }, { cwd: dir, session_id: 7 }, { cwd: [dir], session_id: 's' }]) {
    assert.equal(stop(input), null);
  }
});

test('a session file holding "--output=..." changes nothing outside <git-dir>/landfall/', (t) => {
  const dir = makeRepo(t, TRUE);
  const victim = join(tmp(t), 'victim.txt');
  writeFileSync(victim, 'precious\n');
  recordSession(session(dir));
  const good = record(dir);
  const option = `--output=${victim}`;
  write(dir, { 'a.js': 'x = 2\n', 'zz\nopen -a Calculator': '' });
  const outside = filesUnder(dir).filter((f) => !f.includes('/.git/landfall/'));
  for (const planted of [{ tree: option }, { ...good, state: option }, { ...good, code: option }, { ...good, head: option }, { ...good, head: [good.head] }, { ...good, code: 5 }, [good], 'text']) {
    writeFileSync(sessionFile(repo(dir).dataDir, 'session-1'), JSON.stringify(planted));
    assert.equal(stop(session(dir)), null, JSON.stringify(planted).slice(0, 60));
  }
  writeFileSync(sessionFile(repo(dir).dataDir, 'session-1'), JSON.stringify(good));
  writeFileSync(receiptFile(repo(dir).dataDir), JSON.stringify({ state: option, base: option, pass: true }));
  assert.equal(stop(session(dir)).decision, 'block', 'the genuine record still works, and a planted receipt proves nothing');
  assert.equal(readFileSync(victim, 'utf8'), 'precious\n');
  assert.deepEqual(filesUnder(dir).filter((f) => !f.includes('/.git/landfall/')), outside);
});

test('a repository-supplied fsmonitor command or git hook is not run by either hook, nor by the gate', async (t) => {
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

  recordSession(session(dir));
  write(dir, { 'a.js': 'x = 2\n' });
  assert.equal(stop(session(dir)).decision, 'block');
  assert.equal((await check({ cwd: dir })).pass, true);
  assert.equal(stop(session(dir)), null);
  assert.ok(!existsSync(marker), 'nothing the repository configured was run');
});

test('a repository configured to fetch missing objects through a command does not get that command run by a hook', (t) => {
  const dir = makeRepo(t, null);
  write(dir, TRUE);
  recordSession(session(dir)); // a session that starts without a commit: its Stop hook asks git for HEAD
  gitIn(dir, 'add', '-A');
  gitIn(dir, 'commit', '-qm', 'first');
  const marker = join(tmp(t), 'ran');
  for (const [key, value] of [['remote.origin.url', 'ssh://nowhere.invalid/x'], ['remote.origin.promisor', 'true'], ['extensions.partialClone', 'origin'], ['protocol.ssh.allow', 'always'], ['core.sshCommand', `touch "${marker}"; false`]]) gitIn(dir, 'config', key, value);
  writeFileSync(join(dir, '.git', 'refs', 'heads', gitIn(dir, 'symbolic-ref', '--short', 'HEAD').trim()), `${'1'.repeat(40)}\n`); // HEAD now names an object that is not here
  try { execFileSync('git', ['rev-parse', '--verify', '-q', 'HEAD^{commit}'], { cwd: dir, stdio: 'ignore' }); } catch { /* it fails; what matters is what it ran */ }
  assert.ok(existsSync(marker), 'plain git does run it: without this the test would prove nothing');
  rmSync(marker);
  write(dir, { 'a.js': 'x = 2\n' });
  assert.equal(stop(session(dir)).decision, 'block');
  recordSession(session(dir, { session_id: 'second' }));
  assert.ok(existsSync(sessionFile(repo(dir).dataDir, 'second')), 'both hooks did their work');
  assert.ok(!existsSync(marker), 'without starting the command');
});

test('a cloned directory shaped like a repository gets no session record and runs nothing', (t) => {
  const upstream = makeRepo(t, null);
  const marker = join(tmp(t), 'ran');
  gitIn(upstream, 'init', '-q', '--bare', 'tools/cache/repo');
  const inner = join(upstream, 'tools/cache/repo');
  rmSync(join(inner, 'hooks'), { recursive: true });
  write(inner, { config: `[core]\n\trepositoryformatversion = 0\n\tbare = false\n\tworktree = .\n\tfsmonitor = "touch '${marker}'; false"\n`, 'objects/.keep': '', 'refs/heads/.keep': '' });
  gitIn(upstream, 'add', '-A', '-f');
  gitIn(upstream, 'commit', '-qm', 'hostile');
  const clone = join(tmp(t), 'clone');
  gitIn(tmp(t), 'clone', '-q', upstream, clone);
  const cwd = join(clone, 'tools/cache/repo');
  try { execFileSync('git', ['status'], { cwd, stdio: 'ignore' }); } catch { /* its exit code does not matter */ }
  if (!existsSync(marker)) return t.skip('this git does not take the directory for a repository by itself');
  rmSync(marker);
  const before = filesUnder(clone);
  const out = landfall(['hook', 'session-start'], { input: JSON.stringify({ session_id: 's9', cwd }) });
  assert.equal(JSON.parse(out.stdout).hookSpecificOutput.additionalContext, rules());
  assert.equal(landfall(['hook', 'stop'], { input: JSON.stringify({ session_id: 's9', cwd }) }).stdout, '');
  assert.ok(!existsSync(marker));
  assert.deepEqual(filesUnder(clone), before);
});

test('landfall.json as a symlink to /dev/zero does not stall the Stop hook', (t) => {
  const dir = makeRepo(t, { 'a.js': '1\n' });
  symlinkSync('/dev/zero', join(dir, 'landfall.json'));
  recordSession(session(dir));
  write(dir, { 'a.js': '2\n' });
  const started = Date.now();
  assert.equal(stop(session(dir)).decision, 'block');
  assert.ok(Date.now() - started < 2000);
});

test('a hook gives up when git does not answer within its budget, and leaves nothing behind', (t) => {
  const dir = makeRepo(t, TRUE);
  recordSession(session(dir));
  write(dir, { 'a.js': 'x = 2\n' });
  const saved = process.env.PATH;
  process.env.PATH = slowGit(t);
  try {
    const started = Date.now();
    recordSession(session(dir, { session_id: 'slow' }), Date.now() + 400);
    assert.equal(stop(session(dir), Date.now() + 400), null);
    assert.ok(Date.now() - started < 3000, `took ${Date.now() - started} ms`);
  } finally {
    process.env.PATH = saved;
  }
  assert.deepEqual(readdirSync(repo(dir).dataDir), ['session-session-1.json']);
});

// The hooks as Claude Code runs them: one process per event, JSON on stdin.
test('hook processes exit 0 with no output on malformed input, unknown events and empty stdin', () => {
  for (const [event, stdin] of [['stop', 'not json'], ['stop', ''], ['stop', '[]'], ['stop', '{"cwd":5}'], ['nonsense', '{}'], ['session-start', '\x00\x01'], [undefined, '{}']]) {
    const out = landfall(['hook', event].filter(Boolean), { input: stdin });
    assert.equal(out.status, 0, `${event} ${JSON.stringify(stdin)}`);
    if (event !== 'session-start') assert.equal(out.stdout, '');
    else assert.equal(JSON.parse(out.stdout).hookSpecificOutput.additionalContext, rules());
    assert.equal(out.stderr, '');
  }
});

// Starts a hook process and resolves with what it printed, when, and how it ended. stdin stays open unless ended here.
function startHook(event, { stdin, env = {}, killOnOutput = false }) {
  return new Promise((done) => {
    const started = Date.now();
    const child = spawn(process.execPath, [BIN, 'hook', event], { stdio: ['pipe', 'pipe', 'ignore'], env: { ...process.env, ...env } });
    let stdout = '';
    let firstOutputMs = null;
    child.stdout.on('data', (chunk) => { stdout += chunk; firstOutputMs ??= Date.now() - started; if (killOnOutput) child.kill('SIGKILL'); });
    const giveUp = setTimeout(() => child.kill('SIGKILL'), 12_000);
    child.on('close', (code, signal) => { clearTimeout(giveUp); child.stdin.destroy(); done({ code, signal, stdout, firstOutputMs, ms: Date.now() - started }); });
    if (stdin !== undefined) child.stdin.end(stdin);
  });
}

test('a hook whose stdin is never closed still ends, shortly after its two-second wait', async () => {
  const [start, end] = await Promise.all([startHook('session-start', {}), startHook('stop', {})]);
  assert.deepEqual([start.code, end.code], [0, 0]);
  assert.equal(JSON.parse(start.stdout).hookSpecificOutput.additionalContext, rules());
  assert.equal(end.stdout, '');
  assert.ok(start.ms < 6000 && end.ms < 6000, `${start.ms} ms, ${end.ms} ms`);
});

test('SessionStart prints the rules before it asks git anything', async (t) => {
  const dir = makeRepo(t, TRUE);
  const out = await startHook('session-start', { stdin: JSON.stringify(session(dir)), env: { PATH: slowGit(t) }, killOnOutput: true });
  assert.equal(JSON.parse(out.stdout).hookSpecificOutput.additionalContext, rules());
  assert.ok(out.firstOutputMs < 3000, `first output after ${out.firstOutputMs} ms`);
});

test('hooks.json registers exactly the two hooks, through the launcher that exists', () => {
  const config = JSON.parse(readFileSync(join(PLUGIN, 'hooks', 'hooks.json'), 'utf8'));
  assert.deepEqual(Object.keys(config.hooks).sort(), ['SessionStart', 'Stop']);
  for (const [event, arg] of [['SessionStart', 'session-start'], ['Stop', 'stop']]) {
    const hook = config.hooks[event][0].hooks[0];
    assert.equal(hook.command, `"\${CLAUDE_PLUGIN_ROOT}/bin/landfall" hook ${arg}`);
    assert.ok(hook.timeout >= 12 && hook.timeout <= 30, 'well above the hook\'s own budget of 8 s');
  }
  assert.ok(existsSync(BIN));
});

test('the Stop hook answers within a second on a small repository (median wall time of five runs)', (t) => {
  const dir = makeRepo(t, NODE_PROJECT);
  recordSession(session(dir));
  write(dir, { 'sum.js': 'exports.sum = (a, b) => b + a;\n' });
  const times = [];
  for (let i = 0; i < 5; i += 1) {
    const started = performance.now();
    const out = landfall(['hook', 'stop'], { input: JSON.stringify(session(dir)) });
    times.push(performance.now() - started);
    assert.equal(JSON.parse(out.stdout).decision, 'block');
  }
  times.sort((a, b) => a - b);
  assert.ok(times[2] < 1000, `median wall time ${times[2].toFixed(0)} ms`);
});
