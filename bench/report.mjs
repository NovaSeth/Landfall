#!/usr/bin/env node
// Turns a results directory into tables.
// Usage: node bench/report.mjs <results-dir> [--baseline bare] [--json] [--write <file.md>]
// --write replaces the text between <!-- results:start --> and <!-- results:end --> in the file, so published numbers
// are always the output of this script over committed result files.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { aggregate } from './lib/stats.mjs';

export function loadRecords(dir) {
  return readdirSync(dir)
    .filter((f) => f.endsWith('.json') && f.includes('__'))
    .map((f) => JSON.parse(readFileSync(join(dir, f), 'utf8')));
}

// Sessions the runner discarded as infrastructure failures and ran again, per arm, from its errors.log.
// They are reported because a discard is the one way a session leaves the results.
export function loadDiscards(dir) {
  let text = '';
  try { text = readFileSync(join(dir, 'errors.log'), 'utf8'); } catch { return {}; }
  const counts = {};
  for (const line of text.split('\n')) {
    const arm = /^\S+ \S+__([a-z-]+)__\d+ /.exec(line)?.[1]; // "<time> <task>__<arm>__<run> ..."
    if (arm) counts[arm] = (counts[arm] ?? 0) + 1;
  }
  return counts;
}

const pct = (x) => (x === null || Number.isNaN(x) ? 'n/a' : `${(x * 100).toFixed(0)}%`);
const signed = (x) => `${x >= 0 ? '+' : ''}${(x * 100).toFixed(0)} pp`;
const ci = ([lo, hi], f = pct) => `${f(lo)} to ${f(hi)}`;
const row = (cells) => `| ${cells.join(' | ')} |`;

export function render(records, { baseline = 'bare' } = {}) {
  const { arms, summaries, comparisons } = aggregate(records, { baseline });
  const order = [baseline, ...arms.filter((a) => a !== baseline)].filter((a) => summaries[a]);
  const first = records[0] ?? {};
  const lines = [];
  lines.push(`Model \`${first.model ?? '?'}\`, ${new Set(records.map((r) => r.task)).size} tasks, ${records.length} sessions, ${(first.startedAt ?? '').slice(0, 10)}.`, '');

  lines.push('### Quality', '');
  lines.push(row(['Arm', 'Tasks solved', '95% interval', 'Checks passed', 'Functional', 'Security', 'Performance', 'Discipline']));
  lines.push(row(['---', '---:', '---', '---:', '---:', '---:', '---:', '---:']));
  for (const a of order) {
    const s = summaries[a];
    lines.push(row([a, pct(s.solved), ci(s.solvedCI), pct(s.checks), pct(s.byKind.functional), pct(s.byKind.security), pct(s.byKind.performance), pct(s.byKind.discipline)]));
  }

  lines.push('', '### Predictability and cost', '');
  lines.push(row(['Arm', 'Solved in every run', 'Runs disagree', 'Own tests red at finish', 'Cost per task', 'Time per task', 'Turns', 'Lines added']));
  lines.push(row(['---', '---:', '---:', '---:', '---:', '---:', '---:', '---:']));
  for (const a of order) {
    const s = summaries[a];
    lines.push(row([a, pct(s.stable), pct(s.flaky), pct(s.redAtFinish), `$${s.costUsd.toFixed(2)}`, `${s.wallSec.toFixed(0)} s`, s.turns.toFixed(0), s.added.toFixed(0)]));
  }

  if (Object.keys(comparisons).length) {
    lines.push('', `### Against \`${baseline}\` on the same tasks`, '');
    lines.push(row(['Arm', 'Tasks solved', '95% interval', 'p', 'Checks passed', 'p', 'Better / same / worse', 'Cost', 'Time']));
    lines.push(row(['---', '---:', '---', '---:', '---:', '---:', '---:', '---:', '---:']));
    for (const a of order.filter((x) => x !== baseline)) {
      const c = comparisons[a];
      lines.push(row([a, signed(c.solvedDiff), ci(c.solvedDiffCI, signed), c.p.toFixed(2), signed(c.checksDiff), c.checksP.toFixed(2), `${c.wins} / ${c.ties} / ${c.losses}`, `x${c.costRatio.toFixed(2)}`, `x${c.timeRatio.toFixed(2)}`]));
    }
  }

  lines.push('', '### Per task (runs solved)', '');
  const tasks = [...new Set(records.map((r) => r.task))].sort();
  lines.push(row(['Task', 'Category', ...order]));
  lines.push(row(['---', '---', ...order.map(() => '---:')]));
  for (const task of tasks) {
    const cells = order.map((a) => { const t = summaries[a].perTask.find((x) => x.task === task); return t ? `${t.solved}/${t.runs}` : '-'; });
    lines.push(row([task, records.find((r) => r.task === task).category, ...cells]));
  }
  return `${lines.join('\n')}\n`;
}

// The verdict rule of docs/benchmark.md, as code: each line is one rule with the numbers that decide it.
export function verdict(records, { arm = 'landfall', baseline = 'bare', controls = ['oneline', 'rules'] } = {}) {
  const { summaries, comparisons } = aggregate(records, { baseline });
  const mine = summaries[arm];
  const base = summaries[baseline];
  const versus = comparisons[arm];
  if (!mine || !base || !versus) return [];
  const present = controls.filter((c) => summaries[c]);
  const blocked = records.filter((r) => r.arm === arm && (r.timedOut || (r.session && r.session.subtype !== 'success'))).length;
  const rule = (n, ok, text) => `${n}. ${ok ? 'PASS' : 'FAIL'}: ${text}`;
  return [
    rule(1, mine.checks >= base.checks && mine.solved >= base.solved, `checks passed ${pct(mine.checks)} against ${pct(base.checks)} for ${baseline}; tasks solved ${pct(mine.solved)} against ${pct(base.solved)}`),
    rule(2, present.length > 0 && present.every((c) => mine.checks > summaries[c].checks), `checks passed ${pct(mine.checks)} against ${present.map((c) => `${pct(summaries[c].checks)} for ${c}`).join(' and ') || 'no control arm in this run'}`),
    rule(3, (versus.costRatio <= 1.25 && versus.timeRatio <= 1.25) || versus.solvedDiff >= 0.1, `cost x${versus.costRatio.toFixed(2)}, time x${versus.timeRatio.toFixed(2)}, tasks solved ${signed(versus.solvedDiff)}`),
    rule(4, mine.flaky <= base.flaky, `repetitions disagree on ${pct(mine.flaky)} of tasks against ${pct(base.flaky)} for ${baseline}`),
    rule(5, blocked === 0, `${blocked} session(s) timed out or ended in an error state`),
  ];
}

// Small tasks and scenario tasks are different strata (see docs/benchmark.md) and are never pooled.
export function renderStrata(records, options = {}) {
  const scenario = records.filter((r) => r.category === 'scenario');
  const small = records.filter((r) => r.category !== 'scenario');
  const parts = [];
  const section = (title, subset) => {
    const rules = verdict(subset, options);
    parts.push(`## ${title}\n\n${render(subset, options)}${rules.length ? `\n### Verdict rule for Landfall\n\n${rules.join('\n')}\n` : ''}`);
  };
  if (small.length) section('Small tasks', small);
  if (scenario.length) section('Scenario tasks', scenario);
  return parts.join('\n');
}

// A compact table for the README: one row per arm and stratum, the measures a reader asks about first.
export function renderHeadline(records, { baseline = 'bare' } = {}) {
  const strata = [['Small tasks', records.filter((r) => r.category !== 'scenario')], ['Scenario tasks', records.filter((r) => r.category === 'scenario')]].filter(([, rs]) => rs.length);
  const lines = [`Model \`${records[0].model}\`, ${(records[0].startedAt ?? '').slice(0, 10)}. Hidden checks the agent never saw; cost and time relative to bare Claude Code on the same tasks.`, ''];
  lines.push(row(['Tasks', 'Arm', 'Hidden checks passed', 'Tasks solved', 'Solved in every run', 'Cost', 'Time']));
  lines.push(row(['---', '---', '---:', '---:', '---:', '---:', '---:']));
  for (const [title, subset] of strata) {
    const { arms, summaries, comparisons } = aggregate(subset, { baseline });
    const tasks = new Set(subset.map((r) => r.task)).size;
    for (const a of [baseline, ...arms.filter((x) => x !== baseline)].filter((x) => summaries[x])) {
      const sm = summaries[a];
      const c = comparisons[a];
      lines.push(row([`${title} (${tasks})`, a, pct(sm.checks), pct(sm.solved), pct(sm.stable), c ? `x${c.costRatio.toFixed(2)}` : `$${sm.costUsd.toFixed(2)}`, c ? `x${c.timeRatio.toFixed(2)}` : `${sm.wallSec.toFixed(0)} s`]));
    }
  }
  return `${lines.join('\n')}\n`;
}

const START = '<!-- results:start -->';
const END = '<!-- results:end -->';

// The text of `document` with the region between the markers replaced by `body`.
export function splice(document, body) {
  const from = document.indexOf(START);
  const to = document.indexOf(END);
  if (from < 0 || to < from) throw new Error(`markers ${START} and ${END} not found`);
  return `${document.slice(0, from + START.length)}\n${body.trim()}\n${document.slice(to)}`;
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop())) {
  const args = process.argv.slice(2);
  const take = (flag) => { const at = args.indexOf(flag); return at >= 0 ? args.splice(at, 2)[1] : null; };
  const baseline = take('--baseline') ?? 'bare';
  const target = take('--write');
  const json = args.includes('--json');
  const headline = args.includes('--headline'); // the compact table, from the first directory given
  // Several result directories are reported one after another, never pooled. "dir=Title" gives a directory its heading.
  const named = args.filter((a) => !a.startsWith('--')).map((a) => { const at = a.indexOf('='); return at < 0 ? { dir: resolve(a), title: null } : { dir: resolve(a.slice(0, at)), title: a.slice(at + 1) }; });
  if (!named.length) named.push({ dir: resolve('.'), title: null });
  const sets = named.map((n) => ({ ...n, records: loadRecords(n.dir) }));
  for (const set of sets) if (!set.records.length) { console.error(`no result files in ${set.dir}`); process.exit(1); }
  const text = headline ? renderHeadline(sets[0].records, { baseline }) : sets.length === 1 && !sets[0].title
    ? renderStrata(sets[0].records, { baseline })
    : sets.map((set) => {
      const discards = Object.entries(loadDiscards(set.dir)).map(([arm, n]) => `${arm} ${n}`).join(', ');
      return `# ${set.title ?? set.records[0].model}\n\n${renderStrata(set.records, { baseline })}\nSessions discarded as infrastructure failures and run again: ${discards || 'none'}.\n`;
    }).join('\n');
  if (json) process.stdout.write(`${JSON.stringify(sets.map((set) => ({ dir: set.dir, ...aggregate(set.records, { baseline }) })), null, 2)}\n`);
  else if (target) { writeFileSync(target, splice(readFileSync(target, 'utf8'), text)); console.log(`wrote results into ${target}`); }
  else process.stdout.write(text);
}
