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

// Small tasks and scenario tasks are different strata (see docs/benchmark.md) and are never pooled.
export function renderStrata(records, options = {}) {
  const scenario = records.filter((r) => r.category === 'scenario');
  const small = records.filter((r) => r.category !== 'scenario');
  const parts = [];
  if (small.length) parts.push(`## Small tasks\n\n${render(small, options)}`);
  if (scenario.length) parts.push(`## Scenario tasks\n\n${render(scenario, options)}`);
  return parts.join('\n');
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
  // Several result directories (one per model) are reported one after another, never pooled.
  const dirs = args.filter((a) => !a.startsWith('--')).map((a) => resolve(a));
  if (!dirs.length) dirs.push(resolve('.'));
  const sets = dirs.map((dir) => ({ dir, records: loadRecords(dir) }));
  for (const set of sets) if (!set.records.length) { console.error(`no result files in ${set.dir}`); process.exit(1); }
  const text = sets.length === 1
    ? renderStrata(sets[0].records, { baseline })
    : sets.map((set) => `# ${set.records[0].model}\n\n${renderStrata(set.records, { baseline })}`).join('\n');
  if (json) process.stdout.write(`${JSON.stringify(sets.map((set) => ({ dir: set.dir, ...aggregate(set.records, { baseline }) })), null, 2)}\n`);
  else if (target) { writeFileSync(target, splice(readFileSync(target, 'utf8'), text)); console.log(`wrote results into ${target}`); }
  else process.stdout.write(text);
}
