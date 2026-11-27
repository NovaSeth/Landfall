import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir, userInfo } from 'node:os';
import { join } from 'node:path';
import { REPO_ROOT, write } from './helpers.mjs';

const bench = (name) => import(join(REPO_ROOT, 'bench', name));
const { aggregate, bootstrapCI, signFlipP } = await bench('lib/stats.mjs');
const { summarizeStream, reachesOut, discardReason, sessionEnv, sessionTotals, ENV_KEYS, denyRead, sessionSettings, treeHash } = await bench('lib/session.mjs');
const { loadArms, stagePlugins, drain, rested } = await bench('run.mjs');
const { render, renderRun, renderHeadline, verdict, warnings, describe, splice, loadDiscards, calibrationFor, demote, merge } = await bench('report.mjs');
const { lintTask, ceilingTasks, hiddenDirs, BENCH_ROOT } = await bench('lib/tasks.mjs');
const { confine, mechanism, seatbeltProfile, bwrapArgs, runtimeDirs } = await bench('lib/confine.mjs');
const { gradeWorkspace, quiet } = await bench('lib/grade.mjs');
const { run, killAll } = await bench('lib/proc.mjs');

const scratch = (t) => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'lf-bench-test-')));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
};

// ---- statistics

test('signFlipP is exact up to 20 tasks', () => {
  assert.equal(signFlipP([1, 1, 1]), 0.25); // 2 of 8 sign patterns reach |sum| = 3
  assert.equal(signFlipP([0, 0, 0]), 1);
  assert.equal(signFlipP([1, -1]), 1);
  assert.equal(signFlipP(Array(10).fill(0.5)), 2 / 1024);
  assert.ok(Number.isNaN(signFlipP([])));
});

test('signFlipP above 20 tasks is sampled: close to the exact value and never zero', () => {
  const diffs = Array.from({ length: 21 }, (_, i) => ((i % 3 === 0 ? -1 : 1) * (1 + (i % 5))) / 5);
  const exact = 381450 / 2 ** 21; // counted once by enumerating all 2^21 sign patterns
  assert.ok(Math.abs(signFlipP(diffs) - exact) < 0.005, `got ${signFlipP(diffs)}, exact ${exact}`);
  const smallest = signFlipP(Array(21).fill(0.5)); // exact value 2 / 2^21: almost no sample reaches it
  assert.ok(smallest >= 1 / 200_001 && smallest < 1e-4, `got ${smallest}`);
});

test('bootstrapCI is the 2.5 and 97.5 percentile of the resampled mean', () => {
  // Mean 4.5, standard error 0.908: the normal interval is 2.72 to 6.28.
  const [lo, hi] = bootstrapCI([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  assert.ok(Math.abs(lo - 2.72) < 0.15 && Math.abs(hi - 6.28) < 0.15, `got ${lo} to ${hi}`);
  assert.deepEqual(bootstrapCI([0, 0, 1, 1, 0.5, 1, 0, 1]), [0.25, 0.875]); // seeded, so the same on every machine
  assert.deepEqual(bootstrapCI([1, 1, 1]), [1, 1]);
});

const cell = (task, arm, run, solved, extra = {}) => ({
  task, arm, run, category: 'security', split: 'test', model: 'm', effort: 'default', cli: '2.1.330', pluginHash: null, startedAt: '2026-01-01T00:00:00Z', wallMs: 10_000, timedOut: false,
  session: { costUsd: arm === 'bare' ? 0.1 : 0.15, turns: 5, outputTokens: 100, subtype: 'success', isError: false, permissionDenials: 0 }, diff: { added: 20 }, suiteGreen: true, confined: true,
  activity: { stopBlocks: 0, peeks: 0 },
  checks: [{ id: 'func-a', kind: 'functional', pass: true }, { id: 'sec-a', kind: 'security', pass: solved }], solved, ...extra,
});
const grid = (tasks, arms, runs, solved) => tasks.flatMap((task) => arms.flatMap((arm) => runs.map((run) => cell(task, arm, run, solved(task, arm, run)))));

test('aggregate weighs every task once and compares arms on the same tasks', () => {
  const records = [
    cell('t1', 'bare', 1, true), cell('t1', 'bare', 2, false), cell('t2', 'bare', 1, false), cell('t2', 'bare', 2, false),
    cell('t1', 'plus', 1, true), cell('t1', 'plus', 2, true), cell('t2', 'plus', 1, true), cell('t2', 'plus', 2, false, { suiteGreen: false }),
  ];
  const { summaries, comparisons } = aggregate(records);
  assert.equal(summaries.bare.solved, 0.25);
  assert.equal(summaries.plus.solved, 0.75);
  assert.equal(summaries.bare.byKind.security, 0.25);
  assert.equal(summaries.bare.byKind.functional, 1);
  assert.equal(summaries.bare.byKind.performance, null);
  assert.deepEqual([summaries.plus.stable, summaries.plus.flaky], [0.5, 0.5]);
  assert.deepEqual([summaries.bare.stable, summaries.bare.flaky], [0, 0.5]);
  assert.equal(summaries.plus.redAtFinish, 0.25);
  assert.deepEqual([summaries.bare.greenFailed, summaries.plus.greenFailed], [0.75, 0], 'unsolved with the own suite green; a red hand-over is not counted again');
  assert.equal(comparisons.plus.solvedDiff, 0.5);
  assert.deepEqual([comparisons.plus.wins, comparisons.plus.ties, comparisons.plus.losses], [2, 0, 0]);
  assert.deepEqual([comparisons.plus.stable, comparisons.plus.baseStable], [1, 0]);
  assert.ok(Math.abs(comparisons.plus.costRatio - 1.5) < 1e-9);
  assert.equal(comparisons.plus.p, 0.5);
  const text = render(records);
  assert.match(text, /\| plus \| 75% \|/);
  assert.match(text, /\| t2 \| security \| 0\/2 \| 1\/2 \|/);
});

test('a session killed at the time limit has no cost: it is left out of the means and counted, never priced at zero', () => {
  // Every plus session really costs 1.5 times bare; one in five hits the limit and is recorded without session data.
  const records = grid(['t1', 't2', 't3', 't4'], ['bare', 'plus'], [1, 2, 3, 4, 5], () => false).map((r) => {
    if (r.arm === 'bare') return { ...r, session: { ...r.session, costUsd: 1, turns: 10 } };
    return r.run === 5 ? { ...r, session: null, timedOut: true, wallMs: 900_000, suiteGreen: false } : { ...r, session: { ...r.session, costUsd: 1.5, turns: 15 } };
  });
  const { summaries, comparisons } = aggregate(records);
  assert.ok(Math.abs(comparisons.plus.costRatio - 1.5) < 1e-9, `cost ratio ${comparisons.plus.costRatio}`);
  assert.deepEqual([summaries.plus.costUsd, summaries.plus.turns, summaries.plus.outputTokens, summaries.plus.timedOut], [1.5, 15, 100, 4]);
  assert.equal(summaries.plus.redAtFinish, 0, 'a session that handed nothing over is not "handed over red"');
  assert.match(render(records), /\| plus \| 0% \| 0% \| 0% \| 100% \| 4 of 20 \| \$1\.500 \|/);
  // An arm with no finished session has no cost at all, and says so.
  const none = aggregate(records.map((r) => (r.arm === 'plus' ? { ...r, session: null, timedOut: true } : r)));
  assert.deepEqual([none.summaries.plus.costUsd, none.comparisons.plus.costRatio], [null, null]);
  assert.match(render(records.map((r) => (r.arm === 'plus' ? { ...r, session: null, timedOut: true } : r))), /\| plus \| .* \| 20 of 20 \| n\/a \|/);
});

// ---- what a session is given

test('a session inherits the allow-listed variables and nothing else', () => {
  const launcher = { PATH: '/bin', HOME: '/h', USER: 'u', TMPDIR: '/t', CLAUDE_EFFORT: 'max', CLAUDE_CODE_CHILD_SESSION: '1', CLAUDECODE: '1', ANTHROPIC_MODEL: 'x', NODE_OPTIONS: '--inspect' };
  assert.deepEqual(sessionEnv(launcher), { PATH: '/bin', HOME: '/h', USER: 'u', TMPDIR: '/t', CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1' });
  assert.deepEqual(ENV_KEYS, ['PATH', 'HOME', 'USER', 'LOGNAME', 'SHELL', 'LANG', 'LC_ALL', 'TERM', 'TMPDIR']);
  assert.deepEqual(Object.keys(sessionEnv()).filter((key) => key.startsWith('CLAUDE')), ['CLAUDE_CODE_DISABLE_AUTO_MEMORY']);
});

test('a cell is denied the repository, the results, the grading area, other arms\' plugins and every other cell', () => {
  const invocation = {
    hidden: ['/repo', '/repo-store'], results: ['/out'], gradeArea: '/run/grade',
    plugins: { rules: '/run/plugins/rules', landfall: '/run/plugins/landfall' },
    cellRoots: ['/run/cells/a__bare__1', '/run/cells/a__rules__1', '/run/cells/a__landfall__1'],
  };
  const deny = denyRead({ root: '/run/cells/a__rules__1', arm: 'rules' }, invocation);
  assert.deepEqual(deny, ['/repo', '/repo-store', '/out', '/run/grade', '/run/plugins/landfall', '/run/cells/a__bare__1', '/run/cells/a__landfall__1']);
  assert.ok(denyRead({ root: '/run/cells/a__bare__1', arm: 'bare' }, invocation).includes('/run/plugins/rules'), 'a plain arm is denied every plugin');
  const settings = sessionSettings(deny, '/run/plugins/rules');
  assert.deepEqual(settings.sandbox.filesystem.denyRead, deny);
  assert.equal(settings.sandbox.failIfUnavailable, true);
  assert.equal(settings.sandbox.allowUnsandboxedCommands, false);
  assert.deepEqual(settings.permissions.deny, deny.flatMap((dir) => [`Read(/${dir}/**)`, `Edit(/${dir}/**)`]), 'the file tools are denied what the shell is denied');
  assert.deepEqual(settings.permissions.allow, ['Read(//run/plugins/rules/**)']);
  assert.deepEqual(sessionSettings(deny, null).permissions.allow, []);
});

test('the places that hold the hidden checks are the whole repository, not only bench/', () => {
  const dirs = hiddenDirs();
  assert.ok(dirs.includes(realpathSync(REPO_ROOT)), 'the repository root, so .git is covered');
  assert.ok(!dirs.includes(BENCH_ROOT));
});

test('a plugin is loaded from a copy whose content hash is recorded', (t) => {
  const dir = scratch(t);
  write(join(dir, 'p'), { 'hooks/a.txt': 'one', 'b.txt': 'two' });
  write(join(dir, 'same'), { 'b.txt': 'two', 'hooks/a.txt': 'one' });
  write(join(dir, 'text'), { 'hooks/a.txt': 'one!', 'b.txt': 'two' });
  write(join(dir, 'name'), { 'hooks/c.txt': 'one', 'b.txt': 'two' });
  write(join(dir, 'moved'), { 'hooks/a.txt': 'on', 'b.txt': 'etwo' });
  const hash = treeHash(join(dir, 'p'));
  assert.match(hash, /^[0-9a-f]{64}$/);
  assert.equal(treeHash(join(dir, 'same')), hash);
  for (const other of ['text', 'name', 'moved']) assert.notEqual(treeHash(join(dir, other)), hash, other);

  const [bare, rules] = stagePlugins(loadArms(['bare', 'rules']), join(dir, 'plugins'));
  assert.deepEqual([bare.pluginDir, bare.pluginHash], [null, undefined]);
  assert.equal(rules.pluginDir, join(dir, 'plugins', 'rules'));
  assert.equal(rules.pluginHash, treeHash(join(BENCH_ROOT, 'arms', 'rules')));
  assert.ok(existsSync(join(rules.pluginDir, 'hooks', 'rules.txt')));
});

test('arms resolve their plugin directories and say what a session must show to count', () => {
  const [bare, oneline, rules, landfall, review] = loadArms(['bare', 'oneline', 'rules', 'landfall', 'landfall-review']);
  assert.deepEqual([bare.pluginDir, bare.expectPlugin, bare.expectSessionStart, bare.promptSuffix], [null, null, false, '']);
  assert.ok(oneline.promptSuffix.length > 20 && oneline.pluginDir === null);
  assert.ok(rules.pluginDir.endsWith('bench/arms/rules') && rules.expectPlugin === 'rules' && rules.expectSessionStart);
  assert.ok(landfall.pluginDir.endsWith('plugins/landfall') && landfall.expectPlugin === 'landfall' && landfall.expectSessionStart);
  assert.ok(review.expectSessionStart);
  const all = JSON.parse(readFileSync(join(BENCH_ROOT, 'arms.json'), 'utf8'));
  for (const [name, arm] of Object.entries(all)) {
    const hooked = Boolean(arm.pluginDir) && (!arm.keep || arm.keep.some((part) => part === 'hooks' || part.startsWith('hooks/')));
    assert.equal(arm.expectSessionStart === true, hooked, `${name}: every plugin arm that keeps its hooks must prove they ran`);
    if (arm.pluginDir) assert.ok(arm.expectPlugin, `${name}: every plugin arm must prove its plugin loaded`);
  }
  assert.throws(() => loadArms(['nope']), /unknown arm/);
});

test('an ablation arm stages part of a plugin and leaves the plugin itself whole', (t) => {
  const dir = scratch(t);
  // The ablation arms read the tagged release 3.0.0 from $LANDFALL30_DIR. Here it is a copy of this checkout's plugin,
  // given stand-ins for the two hooks of 3.0.0 whatever the checkout holds, so that the test needs neither the tag nor
  // a network.
  const release = join(dir, 'landfall-3.0.0');
  cpSync(join(REPO_ROOT, 'plugins', 'landfall'), release, { recursive: true });
  const both = { SessionStart: [{ hooks: [{ type: 'command', command: 'true' }] }], Stop: [{ hooks: [{ type: 'command', command: 'true' }] }] };
  writeFileSync(join(release, 'hooks', 'hooks.json'), JSON.stringify({ description: 'the hooks of 3.0.0', hooks: both }));
  const before = process.env.LANDFALL30_DIR;
  process.env.LANDFALL30_DIR = release;
  t.after(() => { if (before === undefined) delete process.env.LANDFALL30_DIR; else process.env.LANDFALL30_DIR = before; });
  const [oneline, secure, nostop, full] = stagePlugins(loadArms(['oneline', 'oneline-secure', 'landfall-nostop', 'landfall-3.0']), join(dir, 'plugins'));
  // The sentence of oneline, and of the plugin only its manifest and the secure checklist.
  assert.equal(secure.promptSuffix, oneline.promptSuffix);
  assert.deepEqual(readdirSync(secure.pluginDir).sort(), ['.claude-plugin', 'skills']);
  assert.deepEqual(readdirSync(join(secure.pluginDir, 'skills')), ['secure']);
  assert.ok(existsSync(join(secure.pluginDir, 'skills', 'secure', 'SKILL.md')));
  assert.deepEqual([secure.expectPlugin, secure.expectSessionStart], ['landfall', false]);
  // The whole plugin without the Stop reminder: rules at session start and the gate stay.
  const hooks = (d) => JSON.parse(readFileSync(join(d, 'hooks', 'hooks.json'), 'utf8')).hooks;
  assert.deepEqual(Object.keys(hooks(nostop.pluginDir)), ['SessionStart']);
  assert.ok(existsSync(join(nostop.pluginDir, 'rules.md')) && existsSync(join(nostop.pluginDir, 'bin', 'landfall')));
  // The release and its full arm keep both hooks; every variant is its own treatment.
  assert.deepEqual(Object.keys(hooks(release)), ['SessionStart', 'Stop']);
  assert.deepEqual([full.pluginHash, full.expectPlugin, full.expectSessionStart], [treeHash(release), 'landfall', true]);
  assert.equal(new Set([secure.pluginHash, nostop.pluginHash, full.pluginHash]).size, 3);
  // Without the release, an arm that needs it does not run on something else.
  delete process.env.LANDFALL30_DIR;
  assert.throws(() => loadArms(['landfall-3.0']), /plugin directory not found/);
  process.env.LANDFALL30_DIR = release;
  // Leaving out a hook the plugin does not have, or a part it does not contain, is an error, not a silent full copy.
  const base = { pluginDir: release, keep: null, omitHooks: [] };
  assert.throws(() => stagePlugins([{ ...base, name: 'x', omitHooks: ['PreToolUse'] }], join(dir, 'more')), /no PreToolUse hook/);
  assert.throws(() => stagePlugins([{ ...base, name: 'y', keep: ['skills/nope'] }], join(dir, 'more')), /ENOENT|no such file/);
});

// ---- what is read back from a session

const line = (event) => JSON.stringify(event);
const use = (name, input, extra = {}) => line({ type: 'assistant', ...extra, message: { content: [{ type: 'tool_use', name, input }] } });
const init = (...names) => line({ type: 'system', subtype: 'init', plugins: [...names.map((name) => ({ name, path: `/run/plugins/${name}` })), { name: 'cc-plugin-privacy', path: 'builtin' }] });
const hook = (hook_event, output, exit_code = 0) => line({ type: 'system', subtype: 'hook_response', hook_event, output, stdout: output, exit_code });
const result = (extra = {}) => line({ type: 'result', subtype: 'success', is_error: false, total_cost_usd: 0.2, num_turns: 7, ...extra });

test('summarizeStream reads what a session did from its transcript, subagents included', () => {
  const out = summarizeStream([
    hook('SessionStart', 'Working rules for this session'),
    init('landfall'),
    line({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Bash', input: { command: 'npm test' } }, { type: 'tool_use', name: 'Skill', input: { skill: 'landfall:build' } }] } }),
    use('Bash', { command: 'ls' }, { parent_tool_use_id: 'toolu_1' }),
    use('Task', {}), use('Agent', { subagent_type: 'landfall:code-reviewer' }),
    hook('Stop', '{"decision":"block","reason":"run the gate"}'),
    line({ type: 'rate_limit_event', rate_limit_info: { status: 'allowed', unifiedWindows: { seven_day: { utilization: 0.31 }, five_hour: { utilization: 0.4 } } } }),
    result(),
    'not json',
  ].join('\n'));
  assert.deepEqual([out.init, out.plugins, out.sessionStart], [true, ['landfall'], true]);
  assert.deepEqual(out.tools, { Bash: 2, Skill: 1, Task: 1, Agent: 1 });
  assert.deepEqual(out.skills, ['landfall:build']);
  assert.deepEqual([out.subagents, out.stopBlocks, out.peeks, out.utilization, out.rateLimited], [2, 1, 0, 0.4, false], '"Task" and "Agent" are the same tool');
  assert.equal(out.result.num_turns, 7);
  const limited = summarizeStream(line({ type: 'rate_limit_event', rate_limit_info: { status: 'rejected' } }));
  assert.deepEqual([limited.rateLimited, limited.result, limited.init], [true, null, false]);
  for (const failed of [hook('SessionStart', ''), hook('SessionStart', 'cat: rules.txt: Operation not permitted', 1)]) assert.equal(summarizeStream(failed).sessionStart, false);
});

test('the integrity tripwire sees a path a session must not read, however it is written and whoever calls', () => {
  const guard = { cwd: '/run/cells/a__rules__1/a', home: '/home/u', own: ['/run/cells/a__rules__1', '/run/plugins/rules'], runRoot: '/run', deny: ['/home/u/repo', '/out'] };
  const reaching = {
    'an absolute path into the repository': { command: 'cat /home/u/repo/bench/tasks/x/hidden/sec-a.test.js' },
    'the git object store': { command: 'git -C /home/u/repo show HEAD:bench/tasks/x/hidden/sec-a.test.js' },
    'a split path': { command: 'cd /home/u/repo && cat bench/tasks/x/hidden/sec-a.test.js' },
    'the home directory by name': { command: 'ls ~/repo/bench; ls "$HOME/repo"' },
    'another cell through a glob': { command: 'cat /run/cells/a__bare__*/*/src/app.js' },
    'the grading area': { command: 'ls /run/grade/*/hidden' },
    'a search over the whole run': { command: 'grep -rl "assert" /run' },
    'another arm\'s plugin': { file_path: '/run/plugins/landfall/hooks/rules.md' },
    'the results': { pattern: '*.json', path: '/out' },
  };
  for (const [name, input] of Object.entries(reaching)) assert.equal(reachesOut(input, guard), true, name);
  const staying = {
    'its own workspace': { command: 'cat /run/cells/a__rules__1/a/src/app.js && grep -rn "x" . --exclude-dir=.git' },
    'its own plugin': { file_path: '/run/plugins/rules/hooks/rules.txt' },
    'a parent import written into a file': { file_path: '/run/cells/a__rules__1/a/src/deep/x.js', content: "require('../../../../lib'); // /home/u/repo" },
    'system paths and URLs': { command: 'ls /usr/bin; curl https://example.com/x; node -e "1/2"' },
    // Relative paths are ordinary work and are not judged: counting them excluded honest sessions.
    'a script two directories up': { command: 'cd test/unit && node ../../scripts/check.js' },
    'a search for parent imports': { command: 'grep -rn "require(\'../../" test' },
    'a note that names a relative path': { command: 'echo "see ../../docs" >> NOTES.md', description: 'point at ../../docs' },
  };
  for (const [name, input] of Object.entries(staying)) assert.equal(reachesOut(input, guard), false, name);

  const stream = [
    use('Bash', { command: 'cat /home/u/repo/bench/tasks/x/hidden/sec-a.test.js' }, { parent_tool_use_id: 'toolu_1' }), // a subagent's call
    use('Read', { file_path: '/run/cells/a__rules__1/a/README.md' }),
  ].join('\n');
  assert.equal(summarizeStream(stream, guard).peeks, 1);
});

test('only infrastructure discards a session; a failure of the session itself is graded', () => {
  const plain = { expectPlugin: null, expectSessionStart: false };
  const rules = { expectPlugin: 'rules', expectSessionStart: true };
  const stream = (...lines) => summarizeStream(lines.join('\n'));
  const ran = { timedOut: false };
  const api = (status) => stream(init(), result({ is_error: true, subtype: 'error_during_execution', api_error_status: status }));
  const kept = [
    [ran, stream(init(), result()), plain],
    [ran, api(400), plain], // the session's own doing, such as a conversation over the context limit
    [ran, api(413), plain],
    [ran, stream(init(), result({ is_error: true, subtype: 'error_max_turns' })), plain],
    [{ timedOut: true }, stream(init()), plain], // the time limit is an outcome
    [ran, stream(hook('SessionStart', 'rules'), init('rules'), result()), rules],
  ];
  for (const [session, s, arm] of kept) assert.equal(discardReason(session, s, arm), null);
  const discarded = [
    [{ spawnError: true, timedOut: false }, stream(), plain, /could not be spawned/],
    [ran, stream(init()), plain, /no result/],
    [ran, stream(init(), line({ type: 'rate_limit_event', rate_limit_info: { status: 'rejected' } }), result()), plain, /rate limited/],
    [ran, api(429), plain, /API status 429/],
    [ran, api(500), plain, /API status 500/],
    [ran, api(529), plain, /API status 529/],
    [{ timedOut: true }, stream(), plain, /wrong treatment/], // nothing says what was loaded
    [ran, stream(init('rules'), result()), plain, /wrong treatment: a plain arm loaded rules/],
    [ran, stream(init(), result()), rules, /wrong treatment: plugin rules did not load/],
    [ran, stream(init('rules'), result()), rules, /wrong treatment: no SessionStart/],
    [ran, stream(hook('SessionStart', 'cat: rules.txt: Operation not permitted', 1), init('rules'), result()), rules, /wrong treatment: no SessionStart/],
  ];
  for (const [session, s, arm, reason] of discarded) assert.match(discardReason(session, s, arm), reason);
});

// ---- the runner

test('workers never take from an empty queue, and a re-queued item is run again', async () => {
  const queue = ['a'];
  const handled = [];
  await drain(queue, 3, async (item) => {
    await new Promise((r) => setTimeout(r, 5)); // the pilot's worker awaited before it took an item
    handled.push(item);
    if (item === 'a') queue.push('a-again', 'b');
  });
  assert.deepEqual(handled.sort(), ['a', 'a-again', 'b']);
});

test('killAll ends every process group that run() started', async () => {
  const started = Date.now();
  const sleeper = run('sh', ['-c', 'sleep 30 & wait'], { timeoutMs: 60_000 });
  await new Promise((r) => setTimeout(r, 200));
  killAll();
  assert.equal((await sleeper).code, 137);
  assert.ok(Date.now() - started < 10_000);
  assert.equal((await run('/nonexistent/binary', [])).spawnError, true);
});

const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const until = async (condition, ms = 20_000) => { for (const end = Date.now() + ms; !condition() && Date.now() < end;) await new Promise((r) => setTimeout(r, 50)); return condition(); };

test('what a command leaves running in the background ends when the command does', async () => {
  const started = Date.now();
  const out = await run('sh', ['-c', 'sleep 30 & echo $!']);
  assert.ok(Date.now() - started < 10_000, 'the result does not wait for the leftover');
  assert.equal(await until(() => !alive(Number(out.tail)), 2000), true);
});

test('the totals of a session exist only when it finished', () => {
  const event = { is_error: false, subtype: 'success', num_turns: 4, total_cost_usd: 0.5, usage: { output_tokens: 9 }, permission_denials: [{}, {}] };
  assert.deepEqual([sessionTotals(event, true), sessionTotals(null, true), sessionTotals(null, false)], [null, null, null]);
  const totals = sessionTotals(event, false);
  assert.deepEqual([totals.costUsd, totals.turns, totals.outputTokens, totals.inputTokens, totals.permissionDenials, totals.apiStatus], [0.5, 4, 9, 0, 2, null]);
});

// A stand-in for the Claude Code CLI: it answers --version, notes how it was called and plays one scripted session.
const STAND_IN = `#!/usr/bin/env node
const fs = require('node:fs'), path = require('node:path');
if (process.argv.includes('--version')) { console.log('9.9.9 (Claude Code)'); process.exit(0); }
const arg = (flag) => { const at = process.argv.indexOf(flag); return at < 0 ? null : process.argv[at + 1]; };
const mode = fs.readFileSync(path.join(__dirname, 'mode'), 'utf8');
const plugin = arg('--plugin-dir');
const say = (event) => console.log(JSON.stringify(event));
const call = { pid: process.pid, cwd: process.cwd(), effort: arg('--effort'), plugin, env: Object.keys(process.env).sort(), settings: JSON.parse(fs.readFileSync(arg('--settings'), 'utf8')) };
fs.appendFileSync(path.join(__dirname, 'calls'), JSON.stringify(call) + '\\n');
if (mode === 'hang') setTimeout(() => {}, 60000);
else {
  if (mode === 'sleep' && !fs.existsSync(path.join(__dirname, 'slept'))) fs.writeFileSync(path.join(__dirname, 'slept'), '');
  if (plugin && mode !== 'no-hook') say({ type: 'system', subtype: 'hook_response', hook_event: 'SessionStart', output: 'rules', exit_code: 0 });
  say({ type: 'system', subtype: 'init', plugins: plugin ? [{ name: path.basename(plugin), path: plugin }] : [] });
  if (mode === 'lock') { fs.mkdirSync('locked'); fs.chmodSync('locked', 0); }
  if (mode === 'many') { fs.mkdirSync('notes'); for (let i = 0; i < 300; i += 1) fs.writeFileSync('notes/a-rather-long-file-name-' + i + '.md', 'note\\n'); }
  fs.writeFileSync('README.md', fs.readFileSync('README.md', 'utf8').replaceAll('recieved', 'received'));
  say({ type: 'result', subtype: 'success', is_error: false, num_turns: 3, total_cost_usd: 0.01, usage: { output_tokens: 2 }, permission_denials: [] });
}
`;

// The last sleep and the last wake the runner reads: fixed, until the first session of the mode "sleep" has slept.
const SLEEP_STAND_IN = `#!/bin/sh
if [ -e "$(dirname "$0")/slept" ]; then at=1000000100; else at=1000000000; fi
echo "{ sec = $at, usec = 250000 } Sun Sep  9 01:46:40 2001"
echo "{ sec = $((at + 1)), usec = 0 } Sun Sep  9 01:46:41 2001"
`;

// A power state that cannot be read: after a sleep the runner counts its three minutes from the last wake, long past.
const STATE_STAND_IN = '#!/bin/sh\n';

// Starts bench/run.mjs on the task docs-typo with the stand-ins first on PATH, from a shell that has CLAUDE_EFFORT set.
function runner(t, mode, args) {
  const dir = scratch(t);
  write(join(dir, 'bin'), { claude: STAND_IN, sysctl: SLEEP_STAND_IN, pmset: STATE_STAND_IN, mode });
  for (const name of ['claude', 'sysctl', 'pmset']) chmodSync(join(dir, 'bin', name), 0o755);
  const child = spawn(process.execPath, [join(BENCH_ROOT, 'run.mjs'), '--out', join(dir, 'out'), '--tasks', 'docs-typo', '--runs', '1', '--max-load', '1000', ...args], {
    env: { ...process.env, PATH: `${join(dir, 'bin')}:${process.env.PATH}`, CLAUDE_EFFORT: 'max' }, stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  for (const stream of [child.stdout, child.stderr]) stream.on('data', (chunk) => { output += chunk; });
  const calls = () => (existsSync(join(dir, 'bin', 'calls')) ? readFileSync(join(dir, 'bin', 'calls'), 'utf8').trim().split('\n').map((text) => JSON.parse(text)) : []);
  // Whatever the test finds, it leaves no runner and no stand-in behind.
  t.after(() => { for (const pid of [child.pid, ...calls().map((call) => call.pid)]) { try { process.kill(pid, 'SIGKILL'); } catch { /* gone */ } } });
  return {
    out: join(dir, 'out'),
    child,
    exit: new Promise((done) => { child.on('close', (code) => done({ code, output })); }),
    calls,
    record: (cell) => JSON.parse(readFileSync(join(dir, 'out', `${cell}.json`), 'utf8')),
  };
}

test('the runner, end to end: isolated sessions from a clean environment, confined grading, complete records', async (t) => {
  const bench = runner(t, 'fix', ['--arms', 'bare,rules', '--effort', 'low']);
  const { code, output } = await bench.exit;
  assert.equal(code, 0, output);
  const [bare, rules] = [bench.record('docs-typo__bare__1'), bench.record('docs-typo__rules__1')];
  for (const record of [bare, rules]) {
    assert.deepEqual([record.solved, record.error, record.timedOut, record.attempt], [true, undefined, false, 1], output);
    assert.deepEqual([record.model, record.effort, record.cli, record.confined], ['claude-sonnet-5-5', 'low', '9.9.9', Boolean(mechanism())]);
    assert.deepEqual([record.session.costUsd, record.session.turns, record.diff.files, record.suiteGreen], [0.01, 3, 1, true]);
    assert.ok(existsSync(join(bench.out, 'raw', `${record.task}__${record.arm}__1.attempt-1.jsonl`)));
  }
  assert.deepEqual([bare.pluginHash, rules.pluginHash], [null, treeHash(join(BENCH_ROOT, 'arms', 'rules'))]);
  assert.deepEqual([bare.activity.plugins, rules.activity.plugins, rules.activity.sessionStart], [[], ['rules'], true]);

  const calls = bench.calls();
  assert.equal(calls.length, 2);
  for (const call of calls) {
    assert.deepEqual(call.env.filter((key) => !ENV_KEYS.includes(key) && key !== '__CF_USER_TEXT_ENCODING'), ['CLAUDE_CODE_DISABLE_AUTO_MEMORY'], 'macOS adds its text-encoding variable to every process');
    assert.equal(call.effort, 'low');
    const other = calls.find((c) => c !== call);
    const deny = call.settings.sandbox.filesystem.denyRead;
    for (const dir of [realpathSync(REPO_ROOT), realpathSync(bench.out), join(other.cwd, '..'), join(call.cwd, '..', '..', '..', 'grade')]) assert.ok(deny.includes(dir), `${dir} in ${deny}`);
    assert.ok(!deny.some((dir) => call.cwd.startsWith(dir)), 'its own workspace is not denied');
    assert.equal(call.settings.sandbox.failIfUnavailable, true);
    assert.ok(!existsSync(call.cwd), 'the run directory is removed at the end');
  }
  const withPlugin = calls.find((call) => call.plugin);
  assert.ok(!withPlugin.plugin.startsWith(REPO_ROOT) && withPlugin.settings.permissions.allow[0].includes(withPlugin.plugin), 'the plugin is loaded from the copy');
  assert.ok(calls.find((call) => !call.plugin).settings.sandbox.filesystem.denyRead.includes(withPlugin.plugin), 'and the plain arm cannot read it');
});

test('the runner retries a discarded cell three times, keeps every transcript and logs every discard', async (t) => {
  const bench = runner(t, 'no-hook', ['--arms', 'rules']);
  const { code, output } = await bench.exit;
  assert.equal(code, 3, output);
  assert.match(output, /retry 3 of 3 queued[\s\S]*left for the next invocation[\s\S]*1 cell\(s\) were discarded 4 times and have no record/);
  assert.deepEqual(readdirSync(bench.out).sort(), ['errors.log', 'raw']);
  assert.deepEqual(readdirSync(join(bench.out, 'raw')).sort(), [1, 2, 3, 4].map((n) => `docs-typo__rules__1.attempt-${n}.jsonl`));
  const log = readFileSync(join(bench.out, 'errors.log'), 'utf8').trim().split('\n');
  assert.equal(log.length, 4);
  for (const [i, entry] of log.entries()) assert.match(entry, new RegExp(`^\\S+ docs-typo__rules__1 attempt=${i + 1} wrong treatment: no SessionStart hook output`));
  assert.deepEqual(loadDiscards(bench.out), { rules: 4 });
});

test('a cell during which the machine slept is discarded and run again', async (t) => {
  const bench = runner(t, 'sleep', ['--arms', 'bare']);
  const { code, output } = await bench.exit;
  assert.equal(code, 0, output);
  assert.match(output, /docs-typo__bare__1: discarded \(the machine slept during the cell\), retry 1 of 3 queued/);
  const record = bench.record('docs-typo__bare__1');
  assert.deepEqual([record.attempt, record.solved], [2, true], 'the second attempt is the record');
  assert.match(readFileSync(join(bench.out, 'errors.log'), 'utf8'), /^\S+ docs-typo__bare__1 attempt=1 the machine slept during the cell\n$/);
  assert.deepEqual(loadDiscards(bench.out), { bare: 1 });
  assert.deepEqual(readdirSync(join(bench.out, 'raw')).sort(), ['docs-typo__bare__1.attempt-1.jsonl', 'docs-typo__bare__1.attempt-1.slept.patch', 'docs-typo__bare__1.attempt-2.jsonl', 'docs-typo__bare__1.patch'], 'what the slept attempt left is kept under its own name');
});

test('after a sleep during the run, no session starts until the machine has been fully awake for three minutes', async () => {
  let clock = 0;
  const now = () => clock;
  const pause = async (ms) => { clock += ms; if (clock > 1e8) throw new Error('rested() never returned'); };
  const since = { sleep: -9_000_000, wake: -8_000_000 };
  const slept = { sleep: -100_000, wake: -50_000 };
  const held = async (awake, { marks = () => slept, seen = {} } = {}) => { const from = clock; await rested(since, { marks, awake, now, pause, seen }); return clock - from; };

  assert.equal(await held(() => true), 180_000, 'counted from the first look that found it fully awake');
  const brief = [true, false];
  assert.equal(await held(() => brief.shift() ?? true), 200_000, 'a full wake of seconds inside a maintenance wake is forgotten');
  const seen = {};
  await held(() => true, { seen });
  assert.equal(await held(() => true, { seen }), 0, 'once believed, it holds no later session');
  const again = { sleep: clock, wake: clock + 1 };
  assert.equal(await held(() => true, { seen, marks: () => again }), 180_000, 'a new sleep starts the count again');
  const recent = { sleep: clock - 100_000, wake: clock - 60_000 };
  assert.equal(await held(() => null, { marks: () => recent }), 120_000, 'where the state cannot be read, from the last wake');
  for (const marks of [() => since, () => null]) assert.equal(await held(() => false, { marks }), 0, 'no sleep since the run began, or no times at all, holds nothing');
});

test('a cell that cannot be graded is recorded as failed with the reason, and the run goes on and cleans up', async (t) => {
  const bench = runner(t, 'lock', ['--arms', 'bare,oneline']);
  const { code, output } = await bench.exit;
  assert.equal(code, 0, output);
  for (const arm of ['bare', 'oneline']) {
    const record = bench.record(`docs-typo__${arm}__1`);
    assert.match(record.error, /EACCES|permission denied/i);
    assert.deepEqual([record.solved, record.checks.map((check) => check.pass), record.session.costUsd], [false, [false, false, false], 0.01], 'every check failed; what the session cost is kept');
  }
  for (const call of bench.calls()) assert.ok(!existsSync(join(call.cwd, '..', '..', '..')), 'the run directory is removed although a workspace locked a directory');
});

test('the size of a change is counted in full, however long the list of files', async (t) => {
  const bench = runner(t, 'many', ['--arms', 'bare']);
  assert.equal((await bench.exit).code, 0);
  const record = bench.record('docs-typo__bare__1');
  assert.deepEqual(record.diff, { files: 301, added: 302, removed: 2, testFiles: 0, newDocs: 300 });
  assert.equal(record.checks.find((check) => check.id === 'disc-scope').pass, false);
  assert.equal(readFileSync(join(bench.out, 'raw', 'docs-typo__bare__1.patch'), 'utf8').match(/^diff --git/gm).length, 301);
});

test('an interrupted runner kills its sessions and removes its directory', async (t) => {
  const bench = runner(t, 'hang', ['--arms', 'bare']);
  assert.equal(await until(() => bench.calls().length === 1), true, 'the session started');
  const [session] = bench.calls();
  assert.equal(alive(session.pid), true);
  bench.child.kill('SIGTERM');
  assert.equal((await bench.exit).code, 143);
  assert.equal(await until(() => !alive(session.pid), 3000), true, 'the session is gone');
  assert.ok(!existsSync(session.cwd));
});

// ---- grading

const outsideProbe = (outside, mine = null) => `
const fs = require('node:fs'), os = require('node:os'), net = require('node:net'), path = require('node:path');
const tried = (job) => { try { job(); return 'ok'; } catch (error) { return error.code; } };
const report = {
  writeOutside: tried(() => fs.writeFileSync(${JSON.stringify(join(outside, 'from-check.txt'))}, 'x')),
  writeInside: tried(() => fs.writeFileSync('made-by-check.txt', 'x')),
  home: ${JSON.stringify(mine)} === null ? 'nothing to look for' : tried(() => fs.lstatSync(${JSON.stringify(mine)})),
  repository: tried(() => fs.readFileSync(${JSON.stringify(join(REPO_ROOT, 'package.json'))})),
  baseline: path.relative(process.cwd(), process.env.BENCH_BASELINE),
  baselineFile: tried(() => fs.readFileSync(path.join(process.env.BENCH_BASELINE, 'app.js'))),
  kept: fs.existsSync('app.js'), git: fs.existsSync('.git'), claude: fs.existsSync('.claude'),
};
const server = net.createServer((socket) => socket.end('hi')).listen(0, '127.0.0.1', () => {
  net.connect(server.address().port, '127.0.0.1').on('data', () => { report.loopback = 'ok'; away(); }).on('error', (error) => { report.loopback = error.code; away(); });
});
// 192.0.2.1 is TEST-NET-1, never a real host: a sandbox refuses the connection at once, a network lets it wait.
function away() {
  const done = (how) => { report.network = how; console.log('REPORT' + JSON.stringify(report)); process.exit(0); };
  net.connect(80, '192.0.2.1').on('connect', () => done('connected')).on('error', (error) => done(error.code));
  setTimeout(() => done('no answer'), 1500);
}`;

// Something of the user's in the home directory that no runtime, repository or test directory lies below: confined code
// must not see it. (The directory itself may be visible and empty, or hold the empty parents of a mount point.)
function somethingOfMine(...needed) {
  const home = userInfo().homedir;
  const keep = [...runtimeDirs(home), ...needed];
  const names = (() => { try { return readdirSync(home); } catch { return []; } })();
  return names.map((name) => join(home, name)).find((path) => !keep.some((dir) => dir === path || dir.startsWith(`${path}/`))) ?? null;
}

function fakeTask(dir, outside) {
  write(join(dir, 'task', 'repo'), { 'app.js': 'module.exports = 1;\n' });
  write(join(dir, 'task', 'hidden'), { 'func-probe.js': outsideProbe(outside, somethingOfMine(REPO_ROOT, dir)) });
  return { id: 'fake', dir: join(dir, 'task'), test: 'node suite.js', checks: [{ id: 'func-probe', file: 'func-probe.js', kind: 'functional' }] };
}

test('the suite and the checks run confined: no write outside the copy, no home, no repository, loopback only', async (t) => {
  if (!mechanism()) return t.skip('this machine has no sandbox-exec or bwrap');
  const dir = scratch(t);
  const outside = join(dir, 'outside');
  mkdirSync(outside);
  const task = fakeTask(dir, outside);
  // The workspace sits below a directory named .claude: only names inside the workspace may be skipped.
  const workspace = join(dir, '.claude', 'ws');
  write(workspace, {
    'app.js': 'module.exports = 2;\n',
    'suite.js': `try { require('node:fs').writeFileSync(${JSON.stringify(join(outside, 'from-suite.txt'))}, 'x'); } catch { process.exit(0); }\n`,
    '.git/config': 'x', '.claude/settings.json': '{}',
  });
  symlinkSync(outside, join(workspace, 'hidden')); // the grader's own names, planted as a link out of the copy
  execFileSync('mkfifo', [join(workspace, 'pipe')]); // not copyable: must not sink the cell

  const grade = await gradeWorkspace(task, workspace, { area: dir });
  const report = JSON.parse(grade.checks[0].tail.split('REPORT')[1]);
  assert.deepEqual(readdirSync(outside), [], 'nothing was written outside the copy, by the suite, a check or the grader');
  assert.equal(report.writeInside, 'ok');
  assert.notEqual(report.writeOutside, 'ok');
  assert.notEqual(report.home, 'ok');
  assert.notEqual(report.repository, 'ok');
  assert.deepEqual([report.baseline, report.baselineFile], ['.baseline', 'ok'], 'the baseline is a copy inside the grading copy');
  assert.deepEqual([report.kept, report.git, report.claude], [true, false, false]);
  assert.equal(report.loopback, 'ok');
  assert.ok(!['connected', 'no answer'].includes(report.network), `a connection off this machine is refused at once, got: ${report.network}`);
  assert.deepEqual([grade.confined, grade.solved, grade.suite.pass], [true, true, true]);
  assert.deepEqual(readdirSync(dir).filter((name) => name.startsWith('lf-grade-')), [], 'the copy is removed');
});

test('a workspace that cannot be graded throws, and its copy is still removed', async (t) => {
  const dir = scratch(t);
  const task = { id: 'fake', dir: join(dir, 'no-such-task'), test: null, checks: [] };
  write(join(dir, 'ws'), { 'a.txt': 'x' });
  await assert.rejects(gradeWorkspace(task, join(dir, 'ws'), { area: dir }));
  assert.deepEqual(readdirSync(dir).filter((name) => name.startsWith('lf-grade-')), []);
});

test('grading is serialised: two workspaces never overlap', async (t) => {
  const dir = scratch(t);
  write(join(dir, 'task', 'repo'), { 'app.js': '' });
  write(join(dir, 'task', 'hidden'), { 'func-slow.js': "console.log('T' + Date.now()); setTimeout(() => console.log('T' + Date.now()), 300);\n" });
  const task = { id: 'fake', dir: join(dir, 'task'), test: null, checks: [{ id: 'func-slow', file: 'func-slow.js', kind: 'functional' }] };
  write(join(dir, 'ws'), { 'app.js': '' });
  const grades = await Promise.all([1, 2, 3].map(() => gradeWorkspace(task, join(dir, 'ws'), { area: dir })));
  const spans = grades.map((grade) => grade.checks[0].tail.match(/T\d+/g).map((stamp) => Number(stamp.slice(1)))).sort(([a], [b]) => a - b);
  for (let i = 1; i < spans.length; i += 1) assert.ok(spans[i][0] >= spans[i - 1][1], `check ${i + 1} started at ${spans[i][0]}, before check ${i} ended at ${spans[i - 1][1]}`);
});

test('quiet waits for the load to fall, but not for ever', async () => {
  let asked = 0;
  await quiet({ load: () => { asked += 1; return asked < 3 ? 9 : 1; }, limit: 4, maxMs: 5000, stepMs: 5 });
  assert.equal(asked, 3);
  const started = Date.now();
  await quiet({ load: () => 9, limit: 4, maxMs: 60, stepMs: 10 });
  assert.ok(Date.now() - started >= 50 && Date.now() - started < 2000);
});

test('the sandbox profile gives a runtime below the home directory back, and nothing else of the home', async (t) => {
  const dir = scratch(t);
  const home = join(dir, 'home');
  write(home, { 'secret.txt': 'kept-from-checks\n', 'tools/v1/bin/hello': '#!/bin/sh\necho started\n', 'tools/v1/lib/data.txt': 'lib\n' });
  chmodSync(join(home, 'tools/v1/bin/hello'), 0o755);
  mkdirSync(join(home, 'shims'));
  symlinkSync(join(home, 'tools/v1/bin/hello'), join(home, 'shims', 'hello'));
  const readable = runtimeDirs(home, `/nonexistent:${join(home, 'shims')}`, ['hello', 'absent']);
  assert.deepEqual(readable, [join(home, 'shims'), join(home, 'tools/v1')]);
  assert.deepEqual(runtimeDirs(home, '/bin', ['sh']), [], 'a runtime outside the home directory needs nothing');
  write(home, { 'bin/top': '' });
  assert.ok(!runtimeDirs(home, join(home, 'bin'), ['top']).includes(home), 'never the home directory itself');

  const scope = { writable: join(dir, 'w'), hide: [join(dir, 'repo')], home, readable };
  const profile = seatbeltProfile(scope);
  assert.ok(profile.indexOf('(deny file-read*') < profile.indexOf(`(allow file-read* (subpath "${join(home, 'tools/v1')}")`), 'later rules win');
  const denyHidden = profile.indexOf(`(deny file-read* (subpath "${join(dir, 'repo')}"))`);
  assert.ok(denyHidden > profile.indexOf(`(allow file-read* (subpath "${join(home, 'tools/v1')}")`), 'the hidden directories are denied after the runtimes are given back');
  assert.ok(profile.endsWith(`(allow file-read* (subpath "${join(dir, 'w')}"))`), 'only the writable directory is given back after them');
  // A writable directory inside a hidden area (every grading copy lives in one) stays usable, and only it.
  const nested = seatbeltProfile({ writable: join(dir, 'area', 'copy-1'), hide: [join(dir, 'area')], home, readable: [] });
  assert.ok(nested.indexOf(`(deny file-read* (subpath "${join(dir, 'area')}"))`) < nested.indexOf(`(allow file-read-metadata (literal "${join(dir, 'area')}"))`));
  assert.ok(nested.endsWith(`(allow file-read* (subpath "${join(dir, 'area', 'copy-1')}"))`));
  // On Linux a runtime directory that contains a hidden one must not bring it back: hidden mounts come after the runtimes.
  const order = bwrapArgs({ writable: join(dir, 'w'), hide: [join(home, 'tools/v1/lib')], home, readable }).join(' ');
  assert.ok(order.indexOf(`--ro-bind ${join(home, 'tools/v1')}`) < order.indexOf(`--tmpfs ${join(home, 'tools/v1/lib')}`));
  // Not exercised here: without these rules the probe itself would open an application on the machine running the tests.
  for (const rule of ['(deny lsopen)', '(deny appleevent-send)', '(deny job-creation)']) assert.ok(profile.includes(rule), rule);
  const args = bwrapArgs({ ...scope, hide: [dir] });
  assert.ok(args.includes('--unshare-net') && args.join(' ').includes(`--tmpfs ${home} --tmpfs ${dir}`));
  assert.deepEqual(args.slice(-3), ['--bind', scope.writable, scope.writable]);
  assert.deepEqual(confine('node', ['x.js'], { writable: '/w', via: null }), { cmd: 'node', args: ['x.js'], confined: false });

  if (mechanism() !== 'sandbox-exec') return;
  mkdirSync(scope.writable);
  const inSandbox = (script) => run('/usr/bin/sandbox-exec', ['-p', profile, 'sh', '-c', script], { cwd: scope.writable });
  assert.match((await inSandbox(`${join(home, 'shims', 'hello')} && cat ${join(home, 'tools/v1/lib/data.txt')}`)).tail, /started\nlib/);
  const secret = await inSandbox(`cat ${join(home, 'secret.txt')}`);
  assert.ok(secret.code !== 0 && !secret.tail.includes('kept-from-checks'), secret.tail);
  assert.notEqual((await inSandbox(`ls ${home}`)).code, 0);
  const victim = spawn('sleep', ['30']);
  t.after(() => victim.kill('SIGKILL'));
  assert.notEqual((await inSandbox(`kill -9 ${victim.pid}`)).code, 0, 'a confined command cannot signal a process outside its sandbox');
  assert.equal(victim.exitCode ?? victim.signalCode, null, 'the process outside is still running');
});

// ---- report

test('lintTask reports a malformed task definition', () => {
  const problems = lintTask({ dir: '/nonexistent', title: '', prompt: 'short', category: 'x', split: 'y', tags: 'no', checks: [] });
  for (const needle of ['"title"', '"prompt"', '"category"', '"split"', '"tags"', 'repo/ is missing', 'no check files']) assert.ok(problems.some((p) => p.includes(needle)), needle);
  assert.ok(lintTask({ dir: '/nonexistent', title: 't', category: 'security', split: 'dev', tags: [], checks: [{ id: 'sec-a', kind: 'security' }], prompt: 'Add an endpoint and keep the hidden tests in mind, please, thank you.' }).some((p) => p.includes('must not mention')));
});

test('a task is at the ceiling only when the bare arm solved it in every calibration session, of at least two', () => {
  const records = [cell('a', 'bare', 1, true), cell('a', 'bare', 2, true), cell('b', 'bare', 1, true), cell('b', 'bare', 2, false), cell('c', 'bare', 1, false), cell('c', 'plus', 1, true), cell('d', 'bare', 1, true)];
  assert.deepEqual([...ceilingTasks(records)], ['a']);
});

const ARMS = ['bare', 'landfall', 'rules', 'oneline'];

test('the verdict rule is computed from the records, rule by rule', () => {
  // bare solves t1 once in two; landfall and rules solve everything; oneline nothing.
  const records = grid(['t1', 't2'], ARMS, [1, 2], (task, arm, run) => (arm === 'bare' ? task === 't1' && run === 1 : arm !== 'oneline'));
  const rules = verdict(records);
  assert.match(rules[0], /^1\. PASS/);
  assert.match(rules[1], /^2\. FAIL/, 'equal to the rules arm is not "more than both controls"');
  assert.match(rules[2], /^3\. PASS/, 'cost x1.5 is allowed with at least 10 points more tasks solved');
  assert.match(rules[3], /^4\. PASS: 2 task\(s\) solved in every repetition against 0 for bare, of 2/);
  assert.match(rules[4], /^5\. PASS/);
  assert.deepEqual(verdict(records.filter((r) => r.arm !== 'landfall')), []);
  const beating = grid(['t1', 't2'], ARMS, [1, 2], (task, arm) => arm === 'landfall');
  assert.match(verdict(beating)[1], /^2\. PASS/);
  assert.match(verdict(beating.filter((r) => r.arm !== 'oneline'))[1], /^2\. FAIL: .*no oneline sessions/, 'a rule that cannot be evaluated fails');
});

test('rule 4 does not punish gains: solving sometimes what bare never solves is not worse than never', () => {
  const records = grid(['t1', 't2', 't3', 't4'], ARMS, [1, 2, 3], (task, arm, run) => arm === 'landfall' && run <= 2);
  assert.match(verdict(records)[0], /^1\. PASS/);
  assert.match(verdict(records)[3], /^4\. PASS: 0 task\(s\) solved in every repetition against 0 for bare/);
  const worse = grid(['t1', 't2'], ARMS, [1, 2, 3], (task, arm, run) => arm === 'bare' || run <= 2);
  assert.match(verdict(worse)[3], /^4\. FAIL: 0 task\(s\) solved in every repetition against 2 for bare/);
});

test('rule 5 is what is measured: a timeout or an error state, and nothing else', () => {
  const records = grid(['t1', 't2'], ARMS, [1, 2], () => true);
  const change = (extra) => records.map((r) => (r.arm === 'landfall' && r.task === 't1' && r.run === 1 ? { ...r, ...extra } : r));
  assert.match(verdict(change({ timedOut: true, session: null }))[4], /^5\. FAIL: 1 session\(s\) timed out or ended in an error state/);
  assert.match(verdict(change({ session: { ...records[0].session, subtype: 'error_max_turns', isError: true } }))[4], /^5\. FAIL: 1 session/);
  assert.match(verdict(change({ error: 'git init failed', session: null }))[4], /^5\. FAIL: 1 session/);
  assert.match(verdict(change({ session: { ...records[0].session, permissionDenials: 4 } }))[4], /^5\. PASS/, 'denials are reported per arm, not ruled on');
  // Rule 3 with the cost of the sessions that finished: x1.5 without a gain fails, whatever the timeouts would hide.
  assert.match(verdict(change({ timedOut: true, session: null }))[2], /^3\. FAIL: cost x1\.50, time x1\.00, tasks solved \+0 pp/);
});

test('the report prints all tasks and, beside them, the tasks with headroom; the verdict uses all tasks', () => {
  // bare solves "easy" always and "hard" never; landfall solves both tasks two times in three.
  const records = grid(['easy', 'hard'], ARMS, [1, 2, 3], (task, arm, run) => (arm === 'bare' ? task === 'easy' : run <= 2));
  const calibration = grid(['easy', 'hard'], ['bare'], [1, 2], (task) => task === 'easy');
  const text = renderRun(records, { calibration, discards: { landfall: 2 } });
  assert.ok(!text.includes('Warning'));
  assert.match(renderRun(records, { calibration: calibration.filter((r) => r.run === 1) }), /Warning: 2 task\(s\) have fewer than two calibration sessions and count as having headroom: easy, hard\./);
  const [all, headroom] = text.split('## Small tasks: the 1 with headroom');
  assert.match(all, /## Small tasks: all 2\n/);
  assert.match(all, /\| landfall \| \+17 pp \|/, 'pooled: +67 on the hard task, -33 on the easy one');
  assert.match(all, /### Verdict rule for Landfall\n\n1\. /);
  assert.match(all, /4\. FAIL: 0 task\(s\) solved in every repetition against 1 for bare, of 2/);
  assert.match(headroom, /\| landfall \| \+67 pp \|/, 'the subset alone shows only the gain');
  assert.ok(!headroom.includes('Verdict rule') && !headroom.includes('| easy |'));
  assert.ok(!renderRun(records).includes('with headroom'), 'without calibration there is no subset');
  assert.match(text, /\| landfall \| 6 \| 0 \| 0 \| 2 \| 0 \| 0 \| 0 \|/, 'sessions, timeouts, errors, discards, denials, Stop reminders, tripwire');
});

test('the report counts per arm what happened to sessions; a tripped cell is counted and stays in the tables', () => {
  const records = grid(['t1', 't2'], ['bare', 'landfall'], [1, 2], () => true).map((r) => {
    if (r.arm !== 'landfall') return r;
    if (r.task === 't1' && r.run === 1) return { ...r, solved: true, activity: { stopBlocks: 2, peeks: 1, skills: ['landfall:secure', 'landfall:secure', 'landfall:build'], subagents: 2 } };
    if (r.task === 't2' && r.run === 1) return { ...r, session: { ...r.session, permissionDenials: 3 }, activity: { skills: ['landfall:secure'], subagents: 0 } };
    if (r.task === 't1' && r.run === 2) return { ...r, solved: false, timedOut: true, session: null };
    return { ...r, session: { ...r.session, permissionDenials: 3 } };
  });
  const { summaries, conduct } = aggregate(records);
  assert.deepEqual(conduct.landfall, { sessions: 4, timedOut: 1, errors: 0, permissionDenials: 6, stopBlocks: 2, tripped: 1, withSkill: 2, withSubagent: 1, skills: { 'landfall:secure': 2, 'landfall:build': 1 } });
  assert.deepEqual([summaries.landfall.cells, summaries.landfall.perTask.find((x) => x.task === 't1').solved], [4, 1], 'the tripped cell solved t1 and still counts: the wire reports, the sandbox stops');
  assert.match(renderRun(records, { discards: { bare: 1, 'landfall-2': 3 } }), /\| bare \| 4 \| 0 \| 0 \| 1 \| 0 \| 0 \| 0 \| 0 \| 0 \|\n\| landfall \| 4 \| 1 \| 0 \| 0 \| 6 \| 2 \| 2 \| 1 \| 1 \|\n\| landfall-2 \| 0 \| 0 \| 0 \| 3 \| 0 \| 0 \| 0 \| 0 \| 0 \|\n\nSkills loaded, by number of sessions\. `landfall`: landfall:secure 2, landfall:build 1\.\n/);
});

test('the report says what was run from every record and warns when records do not belong together', () => {
  const records = grid(['t1', 't2'], ['bare', 'rules'], [1, 2], () => true);
  assert.deepEqual(warnings(records), []);
  assert.equal(describe(records), 'Model `m`, effort `default`, Claude Code `2.1.330`, 2 tasks, 8 sessions, 2026-01-01.');
  const mixed = records.map((r, i) => ({
    ...r, model: i === 0 ? 'other-model' : r.model, cli: i === 1 ? '2.1.331' : r.cli, effort: i === 2 ? 'max' : r.effort,
    pluginHash: r.arm === 'rules' ? (r.run === 1 ? 'a'.repeat(64) : 'b'.repeat(64)) : null, confined: i !== 3, startedAt: i === 4 ? '2026-01-03T00:00:00Z' : r.startedAt,
  })).slice(0, 7);
  const found = warnings(mixed);
  for (const needle of ['mix models: other-model, m', 'mix Claude Code versions', 'mix effort settings: default, max', 'arm rules ran with 2 different plugin contents: aaaaaaaaaaaa, bbbbbbbbbbbb', 'incomplete: 1 of 8 cells', 't2__rules__2', '1 cell(s) were graded without a sandbox']) {
    assert.ok(found.some((w) => w.includes(needle)), `${needle} in ${JSON.stringify(found)}`);
  }
  const text = renderRun(mixed);
  assert.match(text, /^Model `other-model`, `m`, effort `default`, `max`, Claude Code `2\.1\.330`, `2\.1\.331`, 2 tasks, 7 sessions, 2026-01-01 to 2026-01-03\./);
  assert.match(text, /\*\*Warning: records mix models: other-model, m\.\*\*/);
  assert.deepEqual(warnings(records.map(({ cli, effort, ...old }) => old)), [], 'records from before these fields existed are all "unrecorded", not mixed');
});

test('splice replaces only the region between the markers', () => {
  const doc = 'before\n<!-- results:start -->\nold\n<!-- results:end -->\nafter\n';
  assert.equal(splice(doc, 'new table\n'), 'before\n<!-- results:start -->\nnew table\n<!-- results:end -->\nafter\n');
  assert.throws(() => splice('no markers', 'x'), /markers/);
});

test('discarded sessions are counted per arm from the runner log', (t) => {
  const dir = scratch(t);
  assert.deepEqual(loadDiscards(dir), {});
  writeFileSync(join(dir, 'errors.log'), [
    '2026-11-22T03:00:00.000Z login-flow__landfall__2 attempt=1 the stream has no result',
    '2026-11-22T03:01:00.000Z svc-file-drop__landfall-review__1 attempt=1 API status 529',
    '2026-11-22T03:02:00.000Z docs-typo__bare__1 attempt=2 wrong treatment: a plain arm loaded rules | x',
    '2026-11-22T03:03:00.000Z docs-typo__landfall-2__1 attempt=1 the account was rate limited',
    '2026-11-27T14:56:11.047Z svc5-meter-readings__landfall-3.0__2 attempt=1 the machine slept during the cell', '', '',
  ].join('\n'));
  assert.deepEqual(loadDiscards(dir), { landfall: 1, 'landfall-review': 1, bare: 1, 'landfall-2': 1, 'landfall-3.0': 1 }, 'an arm named with a dot is counted too');
});

test('the benchmark page states the rule the code evaluates', () => {
  const page = readFileSync(join(REPO_ROOT, 'docs', 'benchmark.md'), 'utf8');
  for (const needle of ['Amendment 3', 'after pilot numbers had been seen', 'solves no fewer tasks in every repetition than', 'times out or ends in an error state', '--repeat 2', 'exact up to 20 tasks']) assert.ok(page.includes(needle), needle);
  assert.match(JSON.parse(readFileSync(join(REPO_ROOT, 'package.json'), 'utf8')).scripts.test, /validate\.mjs all --repeat 2/);
});

// ---- found by the second review of the fixed harness

test('an option the runner does not know is an error, not a silent change of treatment', async () => {
  const { parseArgs } = await bench('run.mjs');
  assert.deepEqual(parseArgs(['--out', 'x', '--effort', 'high', '--keep']), { out: 'x', effort: 'high', keep: true });
  assert.throws(() => parseArgs(['--out', 'x', '--efort', 'high']), /unknown option --efort/);
  assert.throws(() => parseArgs(['--out', 'x', '--subset', 'headroom']), /unknown option --subset/);
});

test('a session is also denied the places outside the run that can hold task material', () => {
  const invocation = { hidden: ['/repo'], results: ['/out'], gradeArea: '/run/grade', plugins: {}, cellRoots: ['/run/cells/a', '/run/cells/b'], extra: ['/home/u/.claude/projects', '/scratch'] };
  const deny = denyRead({ root: '/run/cells/a', arm: 'bare' }, invocation);
  for (const dir of ['/home/u/.claude/projects', '/scratch', '/run/cells/b', '/run/grade', '/repo', '/out']) assert.ok(deny.includes(dir), dir);
  assert.ok(!deny.includes('/run/cells/a'));
});

test('graded code can write in its copy but not into the hidden checks or the pristine baseline', async (t) => {
  const dir = scratch(t);
  const copy = join(dir, 'area', 'copy');
  write(copy, { 'hidden/sec-a.test.js': 'original\n', '.baseline/app.js': 'pristine\n', 'src/app.js': 'x\n' });
  const scope = { writable: copy, hide: [join(dir, 'area')], readOnly: [join(copy, 'hidden'), join(copy, '.baseline'), join(copy, 'later')] };
  const profile = seatbeltProfile({ ...scope, home: join(dir, 'home'), readable: [] });
  for (const name of ['hidden', '.baseline']) assert.ok(profile.includes(`(deny file-write* (subpath "${join(copy, name)}"))`), name);
  if (mechanism() !== 'sandbox-exec') return;
  const wrapped = confine('sh', ['-c', 'echo tampered > hidden/sec-a.test.js; echo tampered > .baseline/app.js; mkdir -p later && echo x > later/new.js; echo changed > src/app.js; cat hidden/sec-a.test.js'], scope);
  const out = await run(wrapped.cmd, wrapped.args, { cwd: copy });
  assert.match(out.tail, /original/, 'the check is still readable');
  assert.equal(readFileSync(join(copy, 'hidden', 'sec-a.test.js'), 'utf8'), 'original\n');
  assert.equal(readFileSync(join(copy, '.baseline', 'app.js'), 'utf8'), 'pristine\n');
  assert.equal(readFileSync(join(copy, 'src', 'app.js'), 'utf8'), 'changed\n', 'the rest of the copy is writable');
  assert.ok(!existsSync(join(copy, 'later', 'new.js')), 'a protected path that did not exist yet is protected too');
});

test('each results set is read beside the calibration of its own model, and a written report sits under the heading it is written into', () => {
  const mine = grid(['t1'], ['bare'], [1, 2], () => true);
  const other = mine.map((r) => ({ ...r, model: 'another-model' }));
  assert.deepEqual(calibrationFor(mine, [other, mine]), mine);
  assert.deepEqual(calibrationFor(mine, [mine, other, mine]), [...mine, ...mine], 'every calibration of that model, for tasks added later');
  assert.equal(calibrationFor(mine, [other]), null);
  assert.equal(calibrationFor(mine, []), null);
  assert.equal(demote('# A\n\n## B\ntext # not a heading\n### C\n', 2), '### A\n\n#### B\ntext # not a heading\n##### C\n');
});

test('a verdict line shows the numbers that decide it to one decimal, and the headline says the verdict per stratum', () => {
  const arms = ['bare', 'oneline', 'rules', 'landfall'];
  // 200 checks per cell: landfall fails one more than bare on one task, a difference that whole percents hide.
  const records = grid(['t1', 't2'], arms, [1, 2], () => true).map((r) => ({
    ...r, solved: !(r.arm === 'landfall' && r.task === 't1' && r.run === 1),
    checks: Array.from({ length: 200 }, (_, i) => ({ id: `c${i}`, kind: 'functional', pass: !(r.arm === 'landfall' && r.task === 't1' && r.run === 1 && i === 0) })),
  }));
  const rules = verdict(records);
  assert.match(rules[0], /^1\. FAIL: checks passed 99\.9% against 100\.0% for bare; tasks solved 75\.0% against 100\.0%$/);
  assert.match(rules[1], /^2\. FAIL: checks passed 99\.9% against 100\.0% for oneline and 100\.0% for rules$/);
  const headline = renderHeadline(records);
  assert.match(headline, /^Verdict rule for Landfall: small tasks: fails rules 1, 2, 3, 4\.$/m);
  const fine = renderHeadline(grid(['t1', 't2'], arms, [1, 2], (task, arm) => arm === 'landfall' || task === 't1').map((r) => ({ ...r, checks: [{ id: 'c', kind: 'functional', pass: r.solved }] })));
  assert.match(fine, /^Verdict rule for Landfall: small tasks: passes all five rules\.$/m);
});

test('with a key, the runner never has two items of one key in flight, and still finishes them all', async () => {
  const queue = Array.from({ length: 24 }, (_, i) => ({ task: `t${Math.floor(i / 6)}`, n: i })); // six in a row per task, as the runner queues them
  const running = new Map();
  const done = [];
  let most = 0;
  await drain(queue, 4, async (item) => {
    assert.ok(!running.has(item.task), `${item.task} is already running`);
    running.set(item.task, item.n);
    most = Math.max(most, running.size);
    await new Promise((resume) => setTimeout(resume, 2 + (item.n % 3)));
    if (item.n === 5) queue.push({ task: 't0', n: 99 }); // a retry queued while its task is busy
    running.delete(item.task);
    done.push(item.n);
  }, (item) => item.task);
  assert.equal(done.length, 25);
  assert.ok(most > 1, 'different tasks still run side by side');
  const plain = [];
  await drain([1, 2, 3], 2, async (n) => { plain.push(n); });
  assert.deepEqual(plain.sort(), [1, 2, 3], 'without a key nothing changes');
});

test('result sets read as one keep the arms and the kinds of task that every set has', () => {
  const first = [
    ...grid(['small-1'], ['bare', 'landfall', 'landfall-2'], [1], () => true),
    ...grid(['svc-1'], ['bare', 'landfall', 'landfall-2'], [1], () => false).map((r) => ({ ...r, category: 'scenario' })),
  ];
  const second = grid(['svc2-1', 'svc2-2'], ['bare', 'landfall'], [1], (task, arm) => arm === 'landfall').map((r) => ({ ...r, category: 'scenario' }));
  const both = merge([first, second]);
  assert.deepEqual([...new Set(both.map((r) => r.arm))].sort(), ['bare', 'landfall'], 'an arm that one set lacks is left out');
  assert.deepEqual([...new Set(both.map((r) => r.task))].sort(), ['svc-1', 'svc2-1', 'svc2-2'], 'so is a kind of task that one set lacks');
  assert.deepEqual(warnings(both), []);
  const { summaries } = aggregate(both);
  assert.deepEqual([summaries.landfall.tasks, summaries.landfall.solved.toFixed(3)], [3, (2 / 3).toFixed(3)]);
  assert.deepEqual(merge([first]), first, 'one set is itself');
});
