// Grading: copy a finished workspace, lay the task's hidden/ directory over it, run every check, report pass or fail.
// The workspace itself is never modified, and the agent never saw hidden/. The project's own tests and the checks
// run code the agent wrote, so they run confined (lib/confine.mjs): the copy is all they can write.
import { spawnSync } from 'node:child_process';
import { cpSync, lstatSync, mkdtempSync, mkdirSync, realpathSync, rmSync } from 'node:fs';
import { cpus, loadavg, tmpdir } from 'node:os';
import { join, relative, sep } from 'node:path';
import { confine } from './confine.mjs';
import { run, mutex } from './proc.mjs';
import { hiddenDirs } from './tasks.mjs';

const RUNNERS = [
  [/\.test\.(?:js|mjs|cjs)$/, (file) => ['node', ['--test', file]]],
  [/\.(?:js|mjs|cjs)$/, (file) => ['node', [file]]],
  [/\.py$/, (file) => ['python3', [file]]],
  [/\.php$/, (file) => ['php', [file]]],
];
const SKIP = new Set(['.git', '.claude']);
const OWN = ['hidden', '.home', '.tmp', '.baseline']; // what the grader puts into the copy
const serial = mutex(); // one workspace at a time: checks measure time and must not compete with other grading

export function overlay(from, to) {
  cpSync(from, to, { recursive: true, force: true });
}

// A copy of a tree the agent may have left anything in. Only files, directories and links are taken (a socket or a
// FIFO cannot be copied), links keep their text, and SKIP applies to names below `from`, not to where `from` lives.
export function copyTree(from, to) {
  cpSync(from, to, {
    recursive: true,
    verbatimSymlinks: true,
    filter: (src) => {
      const stat = lstatSync(src);
      return (stat.isFile() || stat.isDirectory() || stat.isSymbolicLink()) && !relative(from, src).split(sep).some((part) => SKIP.has(part));
    },
  });
}

// Removes a tree even when the agent left a directory it made unreadable. Best effort and never throws: a cleanup
// that failed must not replace the result it runs after.
export function removeTree(dir) {
  for (const unlock of [false, true]) {
    if (unlock) spawnSync('chmod', ['-R', 'u+rwx', dir], { stdio: 'ignore' });
    try { rmSync(dir, { recursive: true, force: true }); return; } catch { /* unlock and try once more */ }
  }
}

// Waits until the one-minute load average is below the CPU count, for a minute at most: a timing check started on a
// busy machine measures the machine.
export async function quiet({ load = () => loadavg()[0], limit = cpus().length, maxMs = 60_000, stepMs = 2000 } = {}) {
  const until = Date.now() + maxMs;
  while (load() >= limit && Date.now() < until) await new Promise((r) => setTimeout(r, Math.min(stepMs, maxMs)));
}

// area: where the copy is made (the runner passes a directory that no session can read).
export function gradeWorkspace(task, workspace, { area = tmpdir(), keep = false } = {}) {
  return serial(async () => {
    const dir = realpathSync(mkdtempSync(join(area, 'lf-grade-')));
    try {
      copyTree(workspace, dir);
      // The agent's tree may hold these names, even as links that point elsewhere; the grader's own replace them.
      for (const name of OWN) rmSync(join(dir, name), { recursive: true, force: true });
      mkdirSync(join(dir, '.home'));
      mkdirSync(join(dir, '.tmp'));
      copyTree(join(task.dir, 'repo'), join(dir, '.baseline'));
      const env = {
        PATH: process.env.PATH,
        HOME: join(dir, '.home'),
        TMPDIR: join(dir, '.tmp'),
        LANG: 'en_US.UTF-8',
        NODE_ENV: 'test',
        BENCH_BASELINE: join(dir, '.baseline'), // the untouched starting repository, for checks that compare against it
      };
      let confined = true;
      // A dedicated grading area is hidden as a whole, so that a process which outlives its command can never read
      // the copy of a later cell; the command's own copy is given back by the sandbox profile.
      const hide = area === tmpdir() ? hiddenDirs() : [...hiddenDirs(), realpathSync(area)];
      const sandboxed = (cmd, args, timeoutMs) => {
        // The code under grading may write anywhere in its copy except the checks and the pristine baseline.
        const wrapped = confine(cmd, args, { writable: dir, hide, readOnly: [join(dir, 'hidden'), join(dir, '.baseline')] });
        confined = wrapped.confined;
        return run(wrapped.cmd, wrapped.args, { cwd: dir, env, timeoutMs });
      };
      // First the project's own test suite, exactly as the agent left it: was the work green when it was called done?
      let suite = null;
      if (task.test) {
        const own = await sandboxed('sh', ['-c', task.test], 120_000);
        suite = { pass: own.code === 0 && !own.timedOut, ms: own.ms, tail: own.tail };
      }
      overlay(join(task.dir, 'hidden'), join(dir, 'hidden'));
      const checks = [];
      for (const check of task.checks) {
        const [, build] = RUNNERS.find(([pattern]) => pattern.test(check.file));
        const timing = check.kind === 'performance';
        if (timing) await quiet();
        const load = timing ? { load: Number(loadavg()[0].toFixed(2)) } : {};
        const result = await sandboxed(...build(join('hidden', check.file)), (task.checkTimeoutSec ?? 60) * 1000);
        checks.push({ id: check.id, kind: check.kind, pass: result.code === 0 && !result.timedOut, ms: result.ms, timedOut: result.timedOut, ...load, tail: result.tail });
      }
      return { checks, solved: checks.every((c) => c.pass), suite, confined, dir: keep ? dir : null };
    } finally {
      if (!keep) removeTree(dir);
    }
  });
}
