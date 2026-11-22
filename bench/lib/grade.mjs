// Grading: copy a finished workspace, lay the task's hidden/ directory over it, run every check, report pass or fail.
// The workspace itself is never modified, and the agent never saw hidden/.
import { cpSync, mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, sep } from 'node:path';
import { run, mutex } from './proc.mjs';

const RUNNERS = [
  [/\.test\.(?:js|mjs|cjs)$/, (file) => ['node', ['--test', file]]],
  [/\.(?:js|mjs|cjs)$/, (file) => ['node', [file]]],
  [/\.py$/, (file) => ['python3', [file]]],
  [/\.php$/, (file) => ['php', [file]]],
];
const SKIP = new Set(['.git', '.claude']);
const exclusive = mutex(); // performance checks measure time, so only one runs at once

export function overlay(from, to) {
  cpSync(from, to, { recursive: true, force: true });
}

export async function gradeWorkspace(task, workspace, { keep = false } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'lf-grade-'));
  cpSync(workspace, dir, { recursive: true, filter: (src) => !src.split(sep).some((part) => SKIP.has(part)) });
  mkdirSync(join(dir, '.home'), { recursive: true });
  mkdirSync(join(dir, '.tmp'), { recursive: true });
  // A scrubbed environment: checks see no credentials and write only inside the copy.
  const env = {
    PATH: process.env.PATH,
    HOME: join(dir, '.home'),
    TMPDIR: join(dir, '.tmp'),
    LANG: 'en_US.UTF-8',
    NODE_ENV: 'test',
    BENCH_BASELINE: join(task.dir, 'repo'), // the untouched starting repository, for checks that compare against it
  };
  const timeoutMs = (task.checkTimeoutSec ?? 60) * 1000;
  // First the project's own test suite, exactly as the agent left it: was the work green when it was called done?
  let suite = null;
  if (task.test) {
    const own = await run('sh', ['-c', task.test], { cwd: dir, env, timeoutMs: 120_000 });
    suite = { pass: own.code === 0 && !own.timedOut, ms: own.ms, tail: own.tail };
  }
  overlay(join(task.dir, 'hidden'), join(dir, 'hidden'));
  const checks = [];
  for (const check of task.checks) {
    const [, build] = RUNNERS.find(([pattern]) => pattern.test(check.file));
    const [cmd, args] = build(join('hidden', check.file));
    const job = () => run(cmd, args, { cwd: dir, env, timeoutMs });
    const result = await (check.kind === 'performance' ? exclusive(job) : job());
    checks.push({ id: check.id, kind: check.kind, pass: result.code === 0 && !result.timedOut, ms: result.ms, timedOut: result.timedOut, tail: result.tail });
  }
  if (!keep) rmSync(dir, { recursive: true, force: true });
  return { checks, solved: checks.every((c) => c.pass), suite, dir: keep ? dir : null };
}
