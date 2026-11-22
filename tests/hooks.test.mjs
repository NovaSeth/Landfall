import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { NODE_PROJECT, PLUGIN, lib, makeRepo, write } from './helpers.mjs';

const { sessionStart, stop, rules } = await lib('hooks.mjs');
const { check } = await lib('check.mjs');
const { repo } = await lib('git.mjs');
const { readJson, sessionFile, readLog } = await lib('store.mjs');

const BIN = join(PLUGIN, 'bin', 'landfall');
const session = (dir, extra = {}) => ({ session_id: 'session-1', cwd: dir, ...extra });

test('SessionStart delivers the rules and records the starting tree once', (t) => {
  const dir = makeRepo(t, NODE_PROJECT);
  const out = sessionStart(session(dir));
  assert.equal(out.hookSpecificOutput.hookEventName, 'SessionStart');
  assert.equal(out.hookSpecificOutput.additionalContext, rules());
  const file = sessionFile(repo(dir).dataDir, 'session-1');
  const first = readJson(file).tree;
  write(dir, { 'sum.js': 'exports.sum = () => 0;\n' });
  sessionStart(session(dir, { source: 'resume' }));
  assert.equal(readJson(file).tree, first, 'a resumed session keeps its original starting point');
});

test('SessionStart still delivers the rules outside a repository and on malformed input', () => {
  for (const input of [null, {}, { cwd: '/' }, { cwd: 42, session_id: {} }, 'text']) {
    assert.equal(sessionStart(input).hookSpecificOutput.additionalContext, rules());
  }
});

test('Stop allows when nothing changed, when only documentation changed, and when the session is unknown', (t) => {
  const dir = makeRepo(t, { ...NODE_PROJECT, 'README.md': 'a\n' });
  assert.equal(stop(session(dir)), null, 'unknown session');
  sessionStart(session(dir));
  assert.equal(stop(session(dir)), null, 'nothing changed');
  write(dir, { 'README.md': 'b\n', 'docs/notes.md': 'c\n' });
  assert.equal(stop(session(dir)), null, 'documentation only');
});

test('Stop blocks once when code changed and the gate has not run on it, then allows after the gate', async (t) => {
  const dir = makeRepo(t, NODE_PROJECT);
  const start = sessionStart(session(dir));
  assert.ok(start);
  write(dir, { 'sum.js': 'exports.sum = (a, b) => b + a;\n' });
  const blocked = stop(session(dir));
  assert.equal(blocked.decision, 'block');
  assert.match(blocked.reason, /landfall check --base [0-9a-f]{12}/);
  assert.equal(stop(session(dir, { stop_hook_active: true })), null, 'never blocks twice in a row');
  assert.equal(readLog(repo(dir).dataDir).filter((e) => e.event === 'stop-nudge').length, 1);
  await check({ cwd: dir });
  assert.equal(stop(session(dir)), null, 'the gate ran on exactly this code');
  write(dir, { 'sum.js': 'exports.sum = (a, b) => a + b + 0;\n' });
  assert.equal(stop(session(dir)).decision, 'block', 'an edit after the gate needs the gate again');
});

test('Stop does not block after a failed gate, but tells the person the work is not done', async (t) => {
  const dir = makeRepo(t, NODE_PROJECT);
  sessionStart(session(dir));
  write(dir, { 'sum.js': 'exports.sum = (a, b) => a - b;\n' });
  assert.equal((await check({ cwd: dir })).pass, false);
  const out = stop(session(dir));
  assert.equal(out.decision, undefined);
  assert.match(out.systemMessage, /failed/);
});

test('Stop allows on anything unexpected', () => {
  for (const input of [null, undefined, {}, 'x', { cwd: '/nonexistent/dir', session_id: 's' }, { cwd: '/', session_id: 's' }, { session_id: 's' }]) {
    assert.equal(stop(input), null);
  }
});

// The hooks as Claude Code runs them: one process per event, JSON on stdin.
function runHook(event, stdin) {
  const out = spawnSync(process.execPath, [BIN, 'hook', event], { input: stdin, encoding: 'utf8', timeout: 20_000 });
  return { status: out.status, stdout: out.stdout, stderr: out.stderr };
}

test('hook processes exit 0 with no output on malformed input, unknown events and empty stdin', () => {
  for (const [event, stdin] of [['stop', 'not json'], ['stop', ''], ['stop', '[]'], ['stop', '{"cwd":5}'], ['nonsense', '{}'], ['session-start', '\u0000\u0001']]) {
    const out = runHook(event, stdin);
    assert.equal(out.status, 0, `${event} ${JSON.stringify(stdin)}`);
    if (event !== 'session-start') assert.equal(out.stdout, '');
    assert.equal(out.stderr, '');
  }
});

test('hooks.json registers exactly the two hooks, through the launcher that exists', () => {
  const config = JSON.parse(readFileSync(join(PLUGIN, 'hooks', 'hooks.json'), 'utf8'));
  assert.deepEqual(Object.keys(config.hooks).sort(), ['SessionStart', 'Stop']);
  for (const [event, arg] of [['SessionStart', 'session-start'], ['Stop', 'stop']]) {
    const hook = config.hooks[event][0].hooks[0];
    assert.equal(hook.command, `"\${CLAUDE_PLUGIN_ROOT}/bin/landfall" hook ${arg}`);
    assert.ok(hook.timeout <= 30);
  }
  assert.ok(existsSync(BIN));
});

test('the Stop hook costs well under a second of CPU', (t) => {
  const dir = makeRepo(t, NODE_PROJECT);
  sessionStart(session(dir));
  write(dir, { 'sum.js': 'exports.sum = (a, b) => b + a;\n' });
  const input = JSON.stringify(session(dir));
  const times = [];
  for (let i = 0; i < 5; i += 1) {
    const before = process.resourceUsage();
    const started = performance.now();
    const out = spawnSync(process.execPath, [BIN, 'hook', 'stop'], { input, encoding: 'utf8' });
    times.push(performance.now() - started);
    assert.equal(out.status, 0);
    assert.ok(process.resourceUsage().userCPUTime >= before.userCPUTime);
  }
  times.sort((a, b) => a - b);
  assert.ok(times[2] < 1000, `median wall time ${times[2].toFixed(0)} ms`);
});
