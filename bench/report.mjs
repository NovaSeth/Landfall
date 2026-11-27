#!/usr/bin/env node
// Turns a results directory into tables.
// Usage: node bench/report.mjs <results-dir>[=Title] ... [--calibration <results-dir>]... [--baseline bare] [--json]
//                              [--headline] [--write <file.md>]
// --calibration adds, beside the tables over all tasks, the same tables over the tasks with headroom: those the
// baseline arm did not solve in every calibration session. The verdict rule is evaluated over all tasks. It may be
// repeated: each results directory is read beside the calibration that ran on its own model.
// "dirA+dirB=Title" reads several directories as one set of the same kind of task: it keeps the arms and the kinds of
// task (small, scenario) that every one of the directories has, so a second set of tasks can be read beside the first.
// --write replaces the text between <!-- results:start --> and <!-- results:end --> in the file, so published numbers
// are always the output of this script over committed result files.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { aggregate } from './lib/stats.mjs';
import { ceilingTasks } from './lib/tasks.mjs';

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
    const arm = /^\S+ \S+__([a-z0-9.-]+)__\d+ /.exec(line)?.[1]; // "<time> <task>__<arm>__<run> ..."
    if (arm) counts[arm] = (counts[arm] ?? 0) + 1;
  }
  return counts;
}

const pct = (x) => (x === null || Number.isNaN(x) ? 'n/a' : `${(x * 100).toFixed(0)}%`);
// One decimal where a line is decided by the number: "97% against 97%: FAIL" tells a reader nothing.
const exact = (x) => (x === null || Number.isNaN(x) ? 'n/a' : `${(x * 100).toFixed(1)}%`);
const signed = (x) => `${x >= 0 ? '+' : ''}${(x * 100).toFixed(0)} pp`;
const ci = ([lo, hi], f = pct) => `${f(lo)} to ${f(hi)}`;
const num = (x, digits = 0, unit = '') => (x === null ? 'n/a' : `${x.toFixed(digits)}${unit}`);
const times = (x) => (x === null ? 'n/a' : `x${x.toFixed(2)}`);
const usd = (x) => (x === null ? 'n/a' : `$${x.toFixed(3)}`); // a session of a small model costs less than a cent
const row = (cells) => `| ${cells.join(' | ')} |`;
const distinct = (records, pick) => [...new Set(records.map(pick))].map((v) => v ?? 'unrecorded');

// What was run, read from every record. One record is never taken to speak for the rest.
export function describe(records) {
  const code = (values) => values.map((v) => `\`${v}\``).join(', ');
  const days = records.map((r) => (r.startedAt ?? '').slice(0, 10)).filter(Boolean).sort();
  const when = days.length ? `, ${days[0]}${days.at(-1) === days[0] ? '' : ` to ${days.at(-1)}`}` : '';
  return `Model ${code(distinct(records, (r) => r.model))}, effort ${code(distinct(records, (r) => r.effort))}, Claude Code ${code(distinct(records, (r) => r.cli))}, `
    + `${new Set(records.map((r) => r.task)).size} tasks, ${records.length} sessions${when}.`;
}

// Reasons not to read a directory of records as one experiment. They are printed above its tables.
export function warnings(records) {
  const out = [];
  for (const [what, pick] of [['models', (r) => r.model], ['Claude Code versions', (r) => r.cli], ['effort settings', (r) => r.effort]]) {
    const values = distinct(records, pick);
    if (values.length > 1) out.push(`records mix ${what}: ${values.join(', ')}`);
  }
  const arms = distinct(records, (r) => r.arm);
  for (const arm of arms) {
    const hashes = distinct(records.filter((r) => r.arm === arm), (r) => r.pluginHash ?? null);
    if (hashes.length > 1) out.push(`arm ${arm} ran with ${hashes.length} different plugin contents: ${hashes.map((h) => h.slice(0, 12)).join(', ')}`);
  }
  const tasks = distinct(records, (r) => r.task);
  const repetitions = Math.max(0, ...records.map((r) => r.run));
  const have = new Set(records.map((r) => `${r.task}__${r.arm}__${r.run}`));
  const missing = [];
  for (const task of tasks) for (const arm of arms) for (let run = 1; run <= repetitions; run += 1) if (!have.has(`${task}__${arm}__${run}`)) missing.push(`${task}__${arm}__${run}`);
  if (missing.length) out.push(`the matrix is incomplete: ${missing.length} of ${tasks.length * arms.length * repetitions} cells (task x arm x repetition) have no record, for example ${missing.slice(0, 3).join(', ')}`);
  const unconfined = records.filter((r) => r.confined === false).length;
  if (unconfined) out.push(`${unconfined} cell(s) were graded without a sandbox`);
  return out;
}

// Per arm, how its sessions went: every way a session can leave the tables or bend them is counted here.
export function renderConduct(records, discards = {}, { baseline = 'bare' } = {}) {
  const { arms, conduct } = aggregate(records, { baseline });
  const lines = [row(['Arm', 'Sessions', 'Timed out', 'Error state', 'Discarded and run again', 'Permission denials', 'Stop reminders', 'Loaded a skill', 'Started a subagent', 'Integrity tripwire'])];
  lines.push(row(['---', '---:', '---:', '---:', '---:', '---:', '---:', '---:', '---:', '---:']));
  const used = [];
  for (const a of [...new Set([...arms, ...Object.keys(discards)])].sort()) {
    const c = conduct[a] ?? { sessions: 0, timedOut: 0, errors: 0, permissionDenials: 0, stopBlocks: 0, tripped: 0, withSkill: 0, withSubagent: 0, skills: {} };
    lines.push(row([a, c.sessions, c.timedOut, c.errors, discards[a] ?? 0, c.permissionDenials, c.stopBlocks, c.withSkill, c.withSubagent, c.tripped]));
    const skills = Object.entries(c.skills).sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0]));
    if (skills.length) used.push(`\`${a}\`: ${skills.map(([skill, n]) => `${skill} ${n}`).join(', ')}`);
  }
  // A skill a session never loads changes nothing: which ones were loaded, and in how many sessions.
  return `${lines.join('\n')}\n${used.length ? `\nSkills loaded, by number of sessions. ${used.join('. ')}.\n` : ''}`;
}

export function render(records, { baseline = 'bare', perTask = true } = {}) {
  const { arms, summaries, comparisons } = aggregate(records, { baseline });
  const order = [baseline, ...arms.filter((a) => a !== baseline)].filter((a) => summaries[a]);
  const lines = [];

  lines.push('### Quality', '');
  lines.push(row(['Arm', 'Tasks solved', '95% interval', 'Checks passed', 'Functional', 'Security', 'Performance', 'Discipline']));
  lines.push(row(['---', '---:', '---', '---:', '---:', '---:', '---:', '---:']));
  for (const a of order) {
    const s = summaries[a];
    lines.push(row([a, pct(s.solved), ci(s.solvedCI), pct(s.checks), pct(s.byKind.functional), pct(s.byKind.security), pct(s.byKind.performance), pct(s.byKind.discipline)]));
  }

  // Cost, turns and tokens are means over the sessions that finished; the sessions that timed out are counted beside them.
  lines.push('', '### Predictability and cost', '');
  lines.push(row(['Arm', 'Solved in every run', 'Runs disagree', 'Own tests red at finish', 'Own tests green, a check failed', 'Timed out', 'Cost per session', 'Time', 'Turns', 'Output tokens', 'Lines added']));
  lines.push(row(['---', '---:', '---:', '---:', '---:', '---:', '---:', '---:', '---:', '---:', '---:']));
  for (const a of order) {
    const s = summaries[a];
    lines.push(row([a, pct(s.stable), pct(s.flaky), pct(s.redAtFinish), pct(s.greenFailed), `${s.timedOut} of ${s.cells}`, usd(s.costUsd), num(s.wallSec, 0, ' s'), num(s.turns), num(s.outputTokens), num(s.added)]));
  }

  if (Object.keys(comparisons).length) {
    lines.push('', `### Against \`${baseline}\` on the same tasks`, '');
    lines.push(row(['Arm', 'Tasks solved', '95% interval', 'p', 'Checks passed', 'p', 'Better / same / worse', 'Cost', 'Time']));
    lines.push(row(['---', '---:', '---', '---:', '---:', '---:', '---:', '---:', '---:']));
    for (const a of order.filter((x) => x !== baseline)) {
      const c = comparisons[a];
      lines.push(row([a, signed(c.solvedDiff), ci(c.solvedDiffCI, signed), c.p.toFixed(2), signed(c.checksDiff), c.checksP.toFixed(2), `${c.wins} / ${c.ties} / ${c.losses}`, times(c.costRatio), times(c.timeRatio)]));
    }
  }

  if (perTask) {
    lines.push('', '### Per task (runs solved)', '');
    const tasks = [...new Set(records.map((r) => r.task))].sort();
    lines.push(row(['Task', 'Category', ...order]));
    lines.push(row(['---', '---', ...order.map(() => '---:')]));
    for (const task of tasks) {
      const cells = order.map((a) => { const t = summaries[a].perTask.find((x) => x.task === task); return t ? `${t.solved}/${t.runs}` : '-'; });
      lines.push(row([task, records.find((r) => r.task === task).category, ...cells]));
    }
  }
  return `${lines.join('\n')}\n`;
}

// The verdict rule of docs/benchmark.md (Amendment 3), as code: each line is one rule with the numbers that decide
// it. It is evaluated over every task of a stratum, never over a subset chosen by an earlier result.
export function verdict(records, { arm = 'landfall', baseline = 'bare', controls = ['oneline', 'rules'] } = {}) {
  const { summaries, comparisons } = aggregate(records, { baseline });
  const mine = summaries[arm];
  const base = summaries[baseline];
  const versus = comparisons[arm];
  if (!mine || !base || !versus) return [];
  const present = controls.filter((c) => summaries[c]);
  const failed = records.filter((r) => r.arm === arm && (r.timedOut || r.error || (r.session && (r.session.isError === true || r.session.subtype !== 'success')))).length;
  const withinBudget = versus.costRatio !== null && versus.timeRatio !== null && versus.costRatio <= 1.25 && versus.timeRatio <= 1.25;
  const rule = (n, ok, text) => `${n}. ${ok ? 'PASS' : 'FAIL'}: ${text}`;
  return [
    rule(1, mine.checks >= base.checks && mine.solved >= base.solved, `checks passed ${exact(mine.checks)} against ${exact(base.checks)} for ${baseline}; tasks solved ${exact(mine.solved)} against ${exact(base.solved)}`),
    rule(2, present.length === controls.length && present.every((c) => mine.checks > summaries[c].checks), `checks passed ${exact(mine.checks)} against ${controls.map((c) => (summaries[c] ? `${exact(summaries[c].checks)} for ${c}` : `no ${c} sessions`)).join(' and ')}`),
    rule(3, withinBudget || versus.solvedDiff >= 0.1, `cost ${times(versus.costRatio)}, time ${times(versus.timeRatio)}, tasks solved ${signed(versus.solvedDiff)}`),
    rule(4, versus.stable >= versus.baseStable, `${versus.stable} task(s) solved in every repetition against ${versus.baseStable} for ${baseline}, of ${versus.tasks}`),
    rule(5, failed === 0, `${failed} session(s) timed out or ended in an error state`),
  ];
}

// One results directory: what was run, what to distrust, how the sessions went, then the tables. Small tasks and
// scenario tasks are different strata (see docs/benchmark.md) and are never pooled.
// calibration: the records of a calibration run, or null when none was given.
export function renderRun(records, { baseline = 'bare', discards = {}, calibration = null } = {}) {
  const parts = [`${describe(records)}\n`];
  const ceiling = calibration && ceilingTasks(calibration, baseline);
  const sessions = (task) => calibration.filter((r) => r.arm === baseline && r.task === task).length;
  const thin = calibration ? distinct(records, (r) => r.task).filter((task) => sessions(task) < 2) : [];
  const notes = [...warnings(records), ...(thin.length ? [`${thin.length} task(s) have fewer than two calibration sessions and count as having headroom: ${thin.slice(0, 5).join(', ')}`] : [])];
  for (const warning of notes) parts.push(`**Warning: ${warning}.**\n`);
  parts.push(`### Sessions\n\n${renderConduct(records, discards, { baseline })}`);
  for (const [title, subset] of [['Small tasks', records.filter((r) => r.category !== 'scenario')], ['Scenario tasks', records.filter((r) => r.category === 'scenario')]]) {
    if (!subset.length) continue;
    const count = (rs) => new Set(rs.map((r) => r.task)).size;
    const rules = verdict(subset, { baseline });
    parts.push(`## ${title}: all ${count(subset)}\n\n${render(subset, { baseline })}${rules.length ? `\n### Verdict rule for Landfall\n\n${rules.join('\n')}\n` : ''}`);
    if (!ceiling) continue;
    const headroom = subset.filter((r) => !ceiling.has(r.task));
    // Rule 3 is read here as well: averaged over tasks the model already solves cheaply, an overhead can disappear.
    const costRule = headroom.length ? verdict(headroom, { baseline })[2] : null;
    parts.push(`## ${title}: the ${count(headroom)} with headroom\n\nThe tasks \`${baseline}\` did not solve in every calibration session. A subset chosen by an earlier result of one arm favours the others, so rules 1, 2, 4 and 5 are read over all tasks; rule 3 must hold here too.\n\n${headroom.length ? render(headroom, { baseline, perTask: false }) : 'None.\n'}${costRule ? `\n### Rule 3 on the tasks with headroom\n\n${costRule}\n` : ''}`);
  }
  return parts.join('\n');
}

// A compact table for the README: one row per arm and stratum, the measures a reader asks about first.
export function renderHeadline(records, { baseline = 'bare' } = {}) {
  const strata = [['Small tasks', records.filter((r) => r.category !== 'scenario')], ['Scenario tasks', records.filter((r) => r.category === 'scenario')]].filter(([, rs]) => rs.length);
  const lines = [`${describe(records)} Hidden checks the agent never saw; cost and time relative to bare Claude Code on the same tasks.`, ''];
  const verdicts = [];
  lines.push(row(['Tasks', 'Arm', 'Hidden checks passed', 'Tasks solved', 'Solved in every run', 'Cost', 'Time']));
  lines.push(row(['---', '---', '---:', '---:', '---:', '---:', '---:']));
  for (const [title, subset] of strata) {
    const { arms, summaries, comparisons } = aggregate(subset, { baseline });
    const tasks = new Set(subset.map((r) => r.task)).size;
    const failed = verdict(subset, { baseline }).filter((line) => / FAIL: /.test(line)).map((line) => line[0]);
    if (summaries.landfall) verdicts.push(`${title.toLowerCase()}: ${failed.length ? `fails rule${failed.length > 1 ? 's' : ''} ${failed.join(', ')}` : 'passes all five rules'}`);
    for (const a of [baseline, ...arms.filter((x) => x !== baseline)].filter((x) => summaries[x])) {
      const sm = summaries[a];
      const c = comparisons[a];
      lines.push(row([`${title} (${tasks})`, a, pct(sm.checks), pct(sm.solved), pct(sm.stable), c ? times(c.costRatio) : usd(sm.costUsd), c ? times(c.timeRatio) : num(sm.wallSec, 0, ' s')]));
    }
  }
  // The verdict in one line: the rule is in docs/benchmark.md, and Landfall passes only if both strata pass.
  if (verdicts.length) lines.push('', `Verdict rule for Landfall: ${verdicts.join('; ')}.`);
  return `${lines.join('\n')}\n`;
}

// The calibration that belongs to a set of records: every calibration session run on the same model. Null when there is none.
export function calibrationFor(records, calibrations) {
  const same = calibrations.filter((c) => c[0]?.model === records[0]?.model).flat();
  return same.length ? same : null;
}

// Several sets of records read as one: only the arms and the kinds of task that every set has are kept, so that each
// arm is compared on the same tasks.
export function merge(sets) {
  const kind = (r) => (r.category === 'scenario' ? 'scenario' : 'small');
  const inAll = (pick) => sets.map((set) => new Set(set.map(pick))).reduce((a, b) => new Set([...a].filter((x) => b.has(x))));
  const arms = inAll((r) => r.arm);
  const kinds = inAll(kind);
  return sets.flat().filter((r) => arms.has(r.arm) && kinds.has(kind(r)));
}

// A rendered report with its headings moved n levels down, to sit under a heading of the document it is written into.
export const demote = (text, n) => text.replace(/^#+ /gm, (marks) => '#'.repeat(n) + marks);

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
  const calibrations = [];
  for (let dir = take('--calibration'); dir !== null; dir = take('--calibration')) calibrations.push(loadRecords(resolve(dir)));
  const json = args.includes('--json');
  const headline = args.includes('--headline'); // the compact table, one per directory
  // Result sets are reported one after another. "dir=Title" gives a set its heading; "dirA+dirB" is one set (see above).
  const named = args.filter((a) => !a.startsWith('--')).map((a) => {
    const at = a.indexOf('=');
    const dirs = (at < 0 ? a : a.slice(0, at)).split('+').map((dir) => resolve(dir));
    return { dirs, dir: dirs.join(' + '), title: at < 0 ? null : a.slice(at + 1) };
  });
  if (!named.length) named.push({ dirs: [resolve('.')], dir: resolve('.'), title: null });
  const sum = (counts) => counts.reduce((all, one) => { for (const [arm, n] of Object.entries(one)) all[arm] = (all[arm] ?? 0) + n; return all; }, {});
  const sets = named.map((n) => {
    const records = n.dirs.length > 1 ? merge(n.dirs.map(loadRecords)) : loadRecords(n.dirs[0]);
    const arms = new Set(records.map((r) => r.arm));
    return { ...n, records, discards: Object.fromEntries(Object.entries(sum(n.dirs.map(loadDiscards))).filter(([arm]) => arms.has(arm))) };
  });
  for (const set of sets) if (!set.records.length) { console.error(`no result files in ${set.dir}`); process.exit(1); }
  const titled = (set) => set.title || sets.length > 1;
  const text = headline
    ? sets.map((set) => `${titled(set) ? `**${set.title ?? set.dir}.** ` : ''}${renderHeadline(set.records, { baseline })}`).join('\n')
    : sets.map((set) => `${titled(set) ? `# ${set.title ?? set.dir}\n\n` : ''}${renderRun(set.records, { baseline, discards: set.discards, calibration: calibrationFor(set.records, calibrations) })}`).join('\n');
  if (json) process.stdout.write(`${JSON.stringify(sets.map((set) => ({ dir: set.dir, warnings: warnings(set.records), discards: set.discards, ...aggregate(set.records, { baseline }) })), null, 2)}\n`);
  // In a document the results sit under a second-level heading: the report's own top level becomes the third.
  else if (target) { writeFileSync(target, splice(readFileSync(target, 'utf8'), demote(text, /^# /m.test(text) ? 2 : 1))); console.log(`wrote results into ${target}`); }
  else process.stdout.write(text);
}
