import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chmodSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BIN, NODE_PROJECT, PLUGIN, filesUnder, landfall, lib, makeRepo, tmp, write } from './helpers.mjs';

const { rules, sessionRules } = await lib('hooks.mjs');

// What Claude Code gives a SessionStart hook on stdin.
const input = (cwd, source = 'startup') => JSON.stringify({ session_id: 'session-1', cwd, hook_event_name: 'SessionStart', source });

test('SessionStart delivers the rules as additional context, and nothing else', (t) => {
  const dir = makeRepo(t, NODE_PROJECT);
  assert.deepEqual(sessionRules(), { hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: rules() } });
  const out = landfall(['hook', 'session-start'], { cwd: dir, input: input(dir) });
  assert.deepEqual([out.status, out.stdout, out.stderr], [0, `${JSON.stringify(sessionRules())}\n`, '']);
});

test('the SessionStart hook writes nothing: no object, no index, no file in the working tree or the git directory', (t) => {
  const dir = makeRepo(t, NODE_PROJECT);
  write(dir, { 'sum.js': 'exports.sum = (a, b) => b + a;\n', 'notes.txt': 'untracked\n' });
  const before = filesUnder(dir);
  for (const source of ['startup', 'resume', 'compact']) assert.equal(landfall(['hook', 'session-start'], { cwd: dir, input: input(dir, source) }).status, 0, source);
  assert.deepEqual(filesUnder(dir), before);
});

test('the SessionStart hook starts no program, not even git', (t) => {
  const dir = makeRepo(t, NODE_PROJECT);
  const bin = tmp(t, 'lf-bin-');
  const marker = join(tmp(t), 'ran');
  // Found first on PATH: whatever the hook started by name would leave the marker.
  for (const name of ['git', 'sh']) {
    write(bin, { [name]: `#!/bin/sh\ntouch "${marker}"\nexit 1\n` });
    chmodSync(join(bin, name), 0o755);
  }
  const out = landfall(['hook', 'session-start'], { cwd: dir, input: input(dir), env: { PATH: `${bin}:${process.env.PATH}` } });
  assert.equal(JSON.parse(out.stdout).hookSpecificOutput.additionalContext, rules());
  assert.ok(!existsSync(marker), 'a program was started');
});

// The hook as Claude Code runs it: one process per event, JSON on stdin. A session that loaded an older hooks.json
// may still call "hook stop".
test('hook processes exit 0 with no output on events they do not handle, Stop included, whatever stdin holds', () => {
  for (const [event, stdin] of [['stop', '{}'], ['stop', 'not json'], ['nonsense', '{}'], [undefined, '{}'], ['session-start', ''], ['session-start', '[]'], ['session-start', '\x00\x01']]) {
    const out = landfall(['hook', event].filter(Boolean), { input: stdin });
    assert.equal(out.status, 0, `${event} ${JSON.stringify(stdin)}`);
    if (event !== 'session-start') assert.equal(out.stdout, '');
    else assert.equal(JSON.parse(out.stdout).hookSpecificOutput.additionalContext, rules());
    assert.equal(out.stderr, '');
  }
});

// Starts a hook process whose stdin is never closed, and resolves with what it printed and when it ended.
function startHook(event) {
  return new Promise((done) => {
    const started = Date.now();
    const child = spawn(process.execPath, [BIN, 'hook', event], { stdio: ['pipe', 'pipe', 'ignore'] });
    let stdout = '';
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    const giveUp = setTimeout(() => child.kill('SIGKILL'), 12_000);
    child.on('close', (code) => { clearTimeout(giveUp); child.stdin.destroy(); done({ code, stdout, ms: Date.now() - started }); });
  });
}

test('a hook does not wait for its stdin: it ends at once though stdin is never closed', async () => {
  const [start, end] = await Promise.all([startHook('session-start'), startHook('stop')]);
  assert.deepEqual([start.code, end.code], [0, 0]);
  assert.equal(JSON.parse(start.stdout).hookSpecificOutput.additionalContext, rules());
  assert.equal(end.stdout, '');
  assert.ok(start.ms < 2000 && end.ms < 2000, `${start.ms} ms, ${end.ms} ms`);
});

test('hooks.json registers exactly one hook, SessionStart, through the launcher that exists', () => {
  const config = JSON.parse(readFileSync(join(PLUGIN, 'hooks', 'hooks.json'), 'utf8'));
  assert.deepEqual(Object.keys(config.hooks), ['SessionStart']);
  assert.deepEqual([config.hooks.SessionStart.length, config.hooks.SessionStart[0].hooks.length], [1, 1]);
  const hook = config.hooks.SessionStart[0].hooks[0];
  assert.equal(hook.command, '"${CLAUDE_PLUGIN_ROOT}/bin/landfall" hook session-start');
  assert.ok(hook.timeout >= 12 && hook.timeout <= 30, 'room for a slow start of node, and no long wait at session start');
  assert.ok(existsSync(BIN));
});

test('the SessionStart hook answers within a second (median wall time of five runs)', (t) => {
  const dir = makeRepo(t, NODE_PROJECT);
  const times = [];
  for (let i = 0; i < 5; i += 1) {
    const started = performance.now();
    const out = landfall(['hook', 'session-start'], { cwd: dir, input: input(dir) });
    times.push(performance.now() - started);
    assert.equal(JSON.parse(out.stdout).hookSpecificOutput.additionalContext, rules());
  }
  times.sort((a, b) => a - b);
  assert.ok(times[2] < 1000, `median wall time ${times[2].toFixed(0)} ms`);
});
