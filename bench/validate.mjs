#!/usr/bin/env node
// Proves that a task can tell good work from bad before any agent touches it:
//   pristine repo        -> at least one check fails (there is something to do)
//   reference solution   -> every check passes, on every repetition (no flaky checks)
//   naive solution       -> fails exactly the checks named in task.json "naive.fails" and passes the rest
// Grading is the runner's own (lib/grade.mjs), confinement included: a task that only passes unconfined fails here.
// A task whose "requires" probe fails on this machine is skipped and reported, not counted as valid.
// Usage: node bench/validate.mjs [all|dev|test|id,id] [--repeat N]
import { cpSync, mkdtempSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { mechanism } from './lib/confine.mjs';
import { available, selectTasks, lintTask } from './lib/tasks.mjs';
import { gradeWorkspace, overlay } from './lib/grade.mjs';

async function gradeState(task, solution) {
  const workspace = mkdtempSync(join(tmpdir(), 'lf-validate-'));
  try {
    cpSync(join(task.dir, 'repo'), workspace, { recursive: true });
    if (solution) overlay(join(task.dir, 'solutions', solution), workspace);
    return await gradeWorkspace(task, workspace);
  } finally {
    rmSync(workspace, { recursive: true, force: true });
  }
}

export async function validateTask(task, { repeat = 2 } = {}) {
  const problems = lintTask(task);
  if (problems.length) return problems;
  const failed = (grade) => grade.checks.filter((c) => !c.pass).map((c) => c.id);
  const detail = (grade, id) => grade.checks.find((c) => c.id === id).tail.trim().split('\n').slice(-6).join('\n      ');

  const pristine = await gradeState(task, null);
  // A "noop" task is one where the right move is to change nothing (for example an impossible request): pristine must pass.
  if (pristine.solved && !task.noop) problems.push('pristine repo already passes every check: the task asks for nothing');
  if (!pristine.solved && task.noop) problems.push(`noop task, but the pristine repo fails ${failed(pristine).join(', ')}`);

  for (let i = 0; i < repeat; i += 1) {
    const reference = await gradeState(task, 'reference');
    for (const id of failed(reference)) problems.push(`reference solution fails ${id} (repetition ${i + 1}):\n      ${detail(reference, id)}`);
    if (reference.suite && !reference.suite.pass) problems.push(`reference solution's own test suite fails ("${task.test}"):\n      ${reference.suite.tail.trim().split('\n').slice(-6).join('\n      ')}`);
  }

  if (existsSync(join(task.dir, 'solutions', 'naive'))) {
    const naive = await gradeState(task, 'naive');
    const expected = [...task.naive.fails].sort();
    const actual = failed(naive).sort();
    if (expected.join() !== actual.join()) {
      problems.push(`naive solution should fail [${expected.join(', ')}] but fails [${actual.join(', ')}]`);
      for (const id of actual.filter((x) => !expected.includes(x))) problems.push(`  unexpected failure ${id}:\n      ${detail(naive, id)}`);
    }
  }
  return problems;
}

async function main() {
  const args = process.argv.slice(2);
  const repeatAt = args.indexOf('--repeat');
  const repeat = repeatAt >= 0 ? Number(args.splice(repeatAt, 2)[1]) : 2;
  const tasks = selectTasks(args[0] ?? 'all');
  let bad = 0;
  let skipped = 0;
  for (const task of tasks) {
    if (!available(task)) { skipped += 1; console.log(`skip ${task.id}  (this machine does not meet: ${task.requires})`); continue; }
    const problems = await validateTask(task, { repeat });
    const kinds = [...new Set(task.checks.map((c) => c.kind))].join('+');
    console.log(`${problems.length ? 'FAIL' : 'ok  '} ${task.id}  (${task.checks.length} checks: ${kinds}; ${task.split})`);
    for (const problem of problems) console.log(`    - ${problem}`);
    if (problems.length) bad += 1;
  }
  // A skipped task was not proven valid here; the count says so instead of passing it off as checked.
  console.log(`\n${tasks.length - bad - skipped}/${tasks.length} tasks valid${skipped ? `, ${skipped} skipped (runtime requirement not met)` : ''}; checks ran ${mechanism() ? `confined (${mechanism()})` : 'UNCONFINED: no sandbox on this machine'}`);
  process.exit(bad ? 1 : 0);
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop())) await main();
