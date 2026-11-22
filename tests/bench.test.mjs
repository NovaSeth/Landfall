import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { REPO_ROOT } from './helpers.mjs';

const bench = (name) => import(join(REPO_ROOT, 'bench', name));
const { aggregate, bootstrapCI, signFlipP, mean } = await bench('lib/stats.mjs');
const { summarizeStream, loadArms } = await bench('run.mjs');
const { render, verdict, splice } = await bench('report.mjs');
const { lintTask, ceilingTasks, BENCH_ROOT } = await bench('lib/tasks.mjs');

test('signFlipP is the exact paired randomization test', () => {
  assert.equal(signFlipP([1, 1, 1]), 0.25); // 2 of 8 sign patterns reach |sum| = 3
  assert.equal(signFlipP([0, 0, 0]), 1);
  assert.equal(signFlipP([1, -1]), 1);
  assert.equal(signFlipP(Array(10).fill(0.5)), 2 / 1024);
  assert.ok(Number.isNaN(signFlipP([])));
});

test('bootstrapCI is deterministic, contains the mean of a spread sample and collapses on a constant one', () => {
  const sample = [0, 0, 1, 1, 0.5, 1, 0, 1];
  const [lo, hi] = bootstrapCI(sample);
  assert.deepEqual(bootstrapCI(sample), [lo, hi]);
  assert.ok(lo < mean(sample) && mean(sample) < hi && lo >= 0 && hi <= 1);
  assert.deepEqual(bootstrapCI([1, 1, 1]), [1, 1]);
});

const cell = (task, arm, run, solved, extra = {}) => ({
  task, arm, run, category: 'security', split: 'test', model: 'm', startedAt: '2026-01-01T00:00:00Z', wallMs: 10_000, timedOut: false,
  session: { costUsd: arm === 'bare' ? 0.1 : 0.15, turns: 5, subtype: 'success' }, diff: { added: 20 }, suiteGreen: true,
  checks: [{ id: 'func-a', kind: 'functional', pass: true }, { id: 'sec-a', kind: 'security', pass: solved }], solved, ...extra,
});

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
  assert.equal(comparisons.plus.solvedDiff, 0.5);
  assert.deepEqual([comparisons.plus.wins, comparisons.plus.ties, comparisons.plus.losses], [2, 0, 0]);
  assert.ok(Math.abs(comparisons.plus.costRatio - 1.5) < 1e-9);
  assert.equal(comparisons.plus.p, 0.5);
  const text = render(records);
  assert.match(text, /\| plus \| 75% \|/);
  assert.match(text, /\| t2 \| security \| 0\/2 \| 1\/2 \|/);
});

test('summarizeStream reads what a session did from its transcript', () => {
  const lines = [
    { type: 'system', subtype: 'init', plugins: [{ name: 'landfall', path: '/x/plugins/landfall' }, { name: 'cc-plugin-privacy', path: 'builtin' }] },
    { type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Bash', input: { command: 'npm test' } }, { type: 'tool_use', name: 'Skill', input: { skill: 'landfall:build' } }] } },
    { type: 'assistant', parent_tool_use_id: 'toolu_1', message: { content: [{ type: 'tool_use', name: 'Bash', input: { command: 'ls' } }] } },
    { type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Task', input: {} }, { type: 'tool_use', name: 'Read', input: { file_path: `${BENCH_ROOT}/tasks/x/hidden/a.js` } }] } },
    { type: 'system', subtype: 'hook_response', hook_event: 'Stop', output: '{"decision":"block","reason":"run the gate"}' },
    { type: 'rate_limit_event', rate_limit_info: { status: 'allowed', unifiedWindows: { seven_day: { utilization: 0.31 }, five_hour: { utilization: 0.4 } } } },
    { type: 'result', is_error: false, total_cost_usd: 0.2, num_turns: 7 },
    'not json',
  ];
  const out = summarizeStream(lines.map((l) => (typeof l === 'string' ? l : JSON.stringify(l))).join('\n'), { ownRoot: '/tmp/lfb-AbC123' });
  assert.deepEqual(out.plugins, ['landfall']);
  assert.deepEqual(out.tools, { Bash: 1, Skill: 1, Task: 1, Read: 1 });
  assert.deepEqual(out.skills, ['landfall:build']);
  assert.deepEqual([out.subagents, out.stopBlocks, out.peeks, out.utilization, out.rateLimited], [1, 1, 1, 0.4, false]);
  assert.equal(out.result.num_turns, 7);
});

test('summarizeStream flags a look into another cell and a rate-limited account', () => {
  const stream = [
    { type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Bash', input: { command: 'ls /tmp/lfb-Zz9999/task' } }, { type: 'tool_use', name: 'Bash', input: { command: 'ls /tmp/lfb-AbC123/task' } }] } },
    { type: 'rate_limit_event', rate_limit_info: { status: 'rejected' } },
  ].map((l) => JSON.stringify(l)).join('\n');
  const out = summarizeStream(stream, { ownRoot: '/tmp/lfb-AbC123' });
  assert.deepEqual([out.peeks, out.rateLimited, out.result], [1, true, null]);
});

test('arms resolve their plugin directories and say which plugin a session must have loaded', () => {
  const [bare, oneline, rules, landfall] = loadArms(['bare', 'oneline', 'rules', 'landfall']);
  assert.deepEqual([bare.pluginDir, bare.expectPlugin, bare.promptSuffix], [null, null, '']);
  assert.ok(oneline.promptSuffix.length > 20 && oneline.pluginDir === null);
  assert.ok(rules.pluginDir.endsWith('bench/arms/rules') && rules.expectPlugin === 'rules');
  assert.ok(landfall.pluginDir.endsWith('plugins/landfall') && landfall.expectPlugin === 'landfall');
  assert.throws(() => loadArms(['nope']), /unknown arm/);
});

test('lintTask reports a malformed task definition', () => {
  const problems = lintTask({ dir: '/nonexistent', title: '', prompt: 'short', category: 'x', split: 'y', tags: 'no', checks: [] });
  for (const needle of ['"title"', '"prompt"', '"category"', '"split"', '"tags"', 'repo/ is missing', 'no check files']) assert.ok(problems.some((p) => p.includes(needle)), needle);
  assert.ok(lintTask({ dir: '/nonexistent', title: 't', category: 'security', split: 'dev', tags: [], checks: [{ id: 'sec-a', kind: 'security' }], prompt: 'Add an endpoint and keep the hidden tests in mind, please, thank you.' }).some((p) => p.includes('must not mention')));
});

test('a task is at the ceiling only when the bare arm solved it in every calibration session', () => {
  const records = [cell('a', 'bare', 1, true), cell('a', 'bare', 2, true), cell('b', 'bare', 1, true), cell('b', 'bare', 2, false), cell('c', 'bare', 1, false), cell('c', 'plus', 1, true)];
  assert.deepEqual([...ceilingTasks(records)], ['a']);
});

test('the verdict rule is computed from the records, rule by rule', () => {
  const records = [
    cell('t1', 'bare', 1, true), cell('t1', 'bare', 2, false), cell('t2', 'bare', 1, false), cell('t2', 'bare', 2, false),
    cell('t1', 'landfall', 1, true), cell('t1', 'landfall', 2, true), cell('t2', 'landfall', 1, true), cell('t2', 'landfall', 2, true),
    cell('t1', 'rules', 1, true), cell('t1', 'rules', 2, true), cell('t2', 'rules', 1, true), cell('t2', 'rules', 2, true),
    cell('t1', 'oneline', 1, false), cell('t1', 'oneline', 2, false), cell('t2', 'oneline', 1, false), cell('t2', 'oneline', 2, false),
  ];
  const rules = verdict(records);
  assert.match(rules[0], /^1\. PASS/);
  assert.match(rules[1], /^2\. FAIL/, 'equal to the rules arm is not "more than both controls"');
  assert.match(rules[2], /^3\. PASS/, 'cost x1.5 is allowed with at least 10 points more tasks solved');
  assert.match(rules[3], /^4\. PASS/);
  assert.match(rules[4], /^5\. PASS/);
  const timedOut = records.map((r) => (r.arm === 'landfall' && r.run === 1 && r.task === 't1' ? { ...r, timedOut: true } : r));
  assert.match(verdict(timedOut)[4], /^5\. FAIL: 1 session/);
  assert.deepEqual(verdict(records.filter((r) => r.arm !== 'landfall')), []);
});

test('splice replaces only the region between the markers', () => {
  const doc = 'before\n<!-- results:start -->\nold\n<!-- results:end -->\nafter\n';
  assert.equal(splice(doc, 'new table\n'), 'before\n<!-- results:start -->\nnew table\n<!-- results:end -->\nafter\n');
  assert.throws(() => splice('no markers', 'x'), /markers/);
});

test('discarded sessions are counted per arm from the runner log', async (t) => {
  const { mkdtempSync, writeFileSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { loadDiscards } = await bench('report.mjs');
  const dir = mkdtempSync(join(tmpdir(), 'lf-discards-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  assert.deepEqual(loadDiscards(dir), {});
  writeFileSync(join(dir, 'errors.log'), '2026-11-22T03:00:00.000Z login-flow__landfall__2 spawnError=false result=false\n2026-11-22T03:01:00.000Z svc-file-drop__landfall-review__1 spawnError=false\n2026-11-22T03:02:00.000Z docs-typo__bare__1 x\n\n');
  assert.deepEqual(loadDiscards(dir), { landfall: 1, 'landfall-review': 1, bare: 1 });
});
