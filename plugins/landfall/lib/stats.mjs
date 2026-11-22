// What the gate did in this repository, from its own log. Local only: nothing leaves the machine.
import { readLog } from './store.mjs';

export function summarize(events) {
  const checks = events.filter((e) => e.event === 'check');
  const nudges = events.filter((e) => e.event === 'stop-nudge').length;
  const failed = checks.filter((c) => !c.pass);
  // A "catch" is a failed check that a later check in the log turned into a pass: a defect stopped before it was called done.
  let catches = 0;
  let open = false;
  for (const c of checks) {
    if (!c.pass) open = true;
    else if (open) { catches += 1; open = false; }
  }
  const sorted = checks.map((c) => c.ms).filter(Number.isFinite).sort((a, b) => a - b);
  const count = (key, status) => checks.filter((c) => c.gates?.[key] === status).length;
  return {
    checks: checks.length,
    passed: checks.length - failed.length,
    failed: failed.length,
    passRate: checks.length ? (checks.length - failed.length) / checks.length : null,
    catches,
    nudges,
    testFailures: count('test', 'fail'),
    lintFailures: count('lint', 'fail'),
    typecheckFailures: count('typecheck', 'fail'),
    hygieneFailures: checks.filter((c) => c.fails > 0).length,
    notes: checks.reduce((n, c) => n + (c.warns ?? 0), 0),
    medianSeconds: sorted.length ? sorted[Math.floor(sorted.length / 2)] / 1000 : null,
    since: events.find((e) => typeof e.at === 'string')?.at ?? null,
  };
}

export function renderStats(s) {
  if (!s.checks && !s.nudges) return 'landfall stats: no checks recorded in this repository yet\n';
  const pct = (x) => (x === null ? 'n/a' : `${Math.round(x * 100)}%`);
  return [
    `landfall stats${s.since ? ` (since ${s.since.slice(0, 10)})` : ''}`,
    `  checks run            ${s.checks}`,
    `  pass rate             ${pct(s.passRate)}  (${s.passed} passed, ${s.failed} failed)`,
    `  defects caught        ${s.catches}  (a failed check later turned into a pass)`,
    `  failed on             tests ${s.testFailures}, lint ${s.lintFailures}, typecheck ${s.typecheckFailures}, diff ${s.hygieneFailures}`,
    `  notes raised          ${s.notes}`,
    `  stop reminders        ${s.nudges}  (a session tried to finish without running the gate)`,
    `  median check time     ${s.medianSeconds === null ? 'n/a' : `${s.medianSeconds.toFixed(1)} s`}`,
    '',
  ].join('\n');
}

export const repoStats = (dataDir) => summarize(readLog(dataDir));
