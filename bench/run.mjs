#!/usr/bin/env node
// Runs benchmark cells. A cell is one headless Claude Code session: one task, one arm, one repetition.
// Every arm gets the same prompt, model, effort, tools, environment and sandbox; arms differ only in what is loaded
// (nothing, a sentence, a plugin). The run is resumable: a cell whose result file exists is skipped.
//
// Usage: node bench/run.mjs --out <results-dir> [--arms bare,landfall] [--tasks all|small|scenario|dev|test|id,id]
//                           [--runs 3] [--model claude-sonnet-5-5] [--effort high] [--concurrency 3]
//                           [--max-utilization 0.6] [--max-load <load average>] [--keep]
// --keep leaves the run's temporary directory (workspaces, plugin copies) in place and prints where it is.
// Exit code 3: stopped at the usage cap, or cells were left without a record; the same command resumes.
import { spawnSync } from 'node:child_process';
import { appendFileSync, closeSync, cpSync, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, readdirSync, realpathSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { cpus, homedir, tmpdir } from 'node:os';
import { isAbsolute, join, resolve } from 'node:path';
import { confine, mechanism } from './lib/confine.mjs';
import { gradeWorkspace, quiet, removeTree } from './lib/grade.mjs';
import { killAll, run } from './lib/proc.mjs';
import { denyRead, discardReason, sessionEnv, sessionSettings, sessionTotals, summarizeStream, treeHash } from './lib/session.mjs';
import { BENCH_ROOT, available, hiddenDirs, selectTasks } from './lib/tasks.mjs';

const TOOLS = 'Bash,Edit,Read,Write,Skill,Task,TaskStop'; // files, shell, skills, subagents; no network tools
const GIT = ['-c', 'user.name=bench', '-c', 'user.email=bench@example.invalid', '-c', 'commit.gpgsign=false', '-c', 'init.defaultBranch=main'];
const RETRIES = 3; // of one discarded cell within one invocation

// When the machine last went to sleep and last woke, in milliseconds since the epoch (macOS: `sysctl kern.sleeptime
// kern.waketime`); null where that cannot be read. While a machine sleeps its clocks run on and nothing else does: a
// session's time limit can pass in its sleep, and a check can time out in it.
export function sleepMarks() {
  const out = spawnSync('sysctl', ['-n', 'kern.sleeptime', 'kern.waketime'], { encoding: 'utf8', env: { ...process.env, PATH: `${process.env.PATH}:/usr/sbin:/sbin` } }).stdout ?? '';
  const [sleep, wake] = [...out.matchAll(/sec = (\d+), usec = (\d+)/g)].map(([, sec, usec]) => Number(sec) * 1000 + Math.floor(Number(usec) / 1000));
  return wake === undefined ? null : { sleep, wake };
}

// Whether the machine is fully awake (macOS: `pmset -g systemstate` lists Graphics, which a maintenance wake with the
// lid closed does not); null where that cannot be read.
export function fullyAwake() {
  const out = spawnSync('pmset', ['-g', 'systemstate'], { encoding: 'utf8', env: { ...process.env, PATH: `${process.env.PATH}:/usr/bin` } }).stdout ?? '';
  const capabilities = /Capabilities are:(.*)/.exec(out)?.[1];
  return capabilities === undefined ? null : /\bGraphics\b/.test(capabilities);
}

// When the machine was first found fully awake after its last sleep. A look that finds it otherwise forgets it, so a
// full wake of a few seconds inside a maintenance wake (a notification, with the lid closed) is not believed.
const AWAKE = { sleep: null, at: null };

// After the machine has slept during a run, no session starts until it has been fully awake for three minutes: with the
// lid closed it wakes for seconds at a time on battery and for up to an hour on mains power, and a session started
// in such a wake would sleep with it. Where the state cannot be read, the three minutes count from the last wake.
export async function rested(since, { marks = sleepMarks, awake = fullyAwake, now = Date.now, pause = (ms) => new Promise((done) => setTimeout(done, ms)), seen = AWAKE } = {}) {
  for (let m = marks(); m && since && m.sleep !== since.sleep; m = marks()) {
    const full = awake();
    if (full === false || seen.sleep !== m.sleep) Object.assign(seen, { sleep: m.sleep, at: null });
    if (full === true) seen.at ??= now();
    const from = full === null ? Math.max(m.wake, m.sleep) : seen.at;
    if (from !== null && now() - from >= 180_000) return;
    await pause(10_000);
  }
}

const OPTIONS = new Set(['out', 'arms', 'tasks', 'runs', 'model', 'effort', 'concurrency', 'max-utilization', 'max-load', 'keep', 'deny', 'run-root']);

// An option this runner does not know is an error: a misspelled --effort would silently change every arm's treatment.
export function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i += 1) {
    if (!argv[i].startsWith('--')) throw new Error(`unexpected argument: ${argv[i]}`);
    const key = argv[i].slice(2);
    if (!OPTIONS.has(key)) throw new Error(`unknown option --${key} (known: ${[...OPTIONS].map((o) => `--${o}`).join(', ')})`);
    const value = argv[i + 1] === undefined || argv[i + 1].startsWith('--') ? true : argv[(i += 1)];
    out[key] = value;
  }
  return out;
}

function latestSuperpowers() {
  const base = join(homedir(), '.claude', 'plugins', 'cache', 'claude-plugins-official', 'superpowers');
  if (!existsSync(base)) return null;
  const versions = readdirSync(base).filter((v) => statSync(join(base, v)).isDirectory()).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  return versions.length ? join(base, versions.at(-1)) : null;
}

export function loadArms(names) {
  const all = JSON.parse(readFileSync(join(BENCH_ROOT, 'arms.json'), 'utf8'));
  return names.map((name) => {
    const arm = all[name];
    if (!arm) throw new Error(`unknown arm: ${name} (known: ${Object.keys(all).join(', ')})`);
    let pluginDir = arm.pluginDir ?? null;
    // "$NAME" takes the directory from the environment: a plugin that lives outside this repository.
    if (pluginDir?.startsWith('$')) pluginDir = process.env[pluginDir.slice(1)] ?? (pluginDir === '$SUPERPOWERS_DIR' ? latestSuperpowers() : null);
    if (pluginDir && !isAbsolute(pluginDir)) pluginDir = resolve(BENCH_ROOT, pluginDir);
    if (arm.pluginDir && (!pluginDir || !existsSync(pluginDir))) throw new Error(`arm ${name}: plugin directory not found (${arm.pluginDir})`);
    // "promptSuffixOf" reuses another arm's sentence, so that two arms cannot drift apart on it.
    if (arm.promptSuffixOf && typeof all[arm.promptSuffixOf]?.promptSuffix !== 'string') throw new Error(`arm ${name}: promptSuffixOf names no arm with a sentence (${arm.promptSuffixOf})`);
    return {
      name, label: arm.label, pluginDir, promptPrefix: arm.promptPrefix ?? '',
      promptSuffix: arm.promptSuffix ?? (arm.promptSuffixOf ? all[arm.promptSuffixOf].promptSuffix : ''),
      // A variant of a plugin for an ablation: the parts it keeps (paths in the plugin directory; the rest is left out of
      // the copy) and the hook events it drops. The plugin's own text is never changed.
      keep: arm.keep ?? null, omitHooks: arm.omitHooks ?? [],
      // The plugin a session of this arm must report at start, and whether its SessionStart hook must have delivered text.
      expectPlugin: arm.expectPlugin ?? null, expectSessionStart: arm.expectSessionStart === true,
      // A command some plugins need once per repository before a session (argv; "$PLUGIN_DIR" is replaced), and paths it creates.
      setup: arm.setup ?? null, exclude: arm.exclude ?? [],
    };
  });
}

// Each arm's plugin is copied once per invocation and loaded from the copy: the working tree may change while a run
// lasts, and no session is handed a path into the repository. The hash of the copy goes into every record.
export function stagePlugins(arms, dir) {
  return arms.map((arm) => {
    if (!arm.pluginDir) return arm;
    const copy = join(dir, arm.name);
    for (const part of arm.keep ?? ['.']) cpSync(join(arm.pluginDir, part), join(copy, part), { recursive: true, verbatimSymlinks: true });
    if (arm.omitHooks?.length) {
      const file = join(copy, 'hooks', 'hooks.json');
      const spec = JSON.parse(readFileSync(file, 'utf8'));
      for (const event of arm.omitHooks) {
        if (!spec.hooks?.[event]) throw new Error(`arm ${arm.name}: the plugin has no ${event} hook to leave out`);
        delete spec.hooks[event];
      }
      writeFileSync(file, `${JSON.stringify(spec, null, 2)}\n`);
    }
    return { ...arm, pluginDir: copy, pluginHash: treeHash(copy) };
  });
}

// Runs `handle` over the queue with a fixed number of workers. A worker takes its item before it awaits anything:
// one that waited first could find the queue emptied by another worker and take nothing. With `keyOf`, two items of
// one key never run at the same time: a worker takes the first queued item whose key is free, and when every queued
// item is taken it waits for a running one to end.
export async function drain(queue, workers, handle, keyOf = null) {
  const busy = new Set();
  let waiting = [];
  const worker = async () => {
    while (queue.length) {
      const at = keyOf ? queue.findIndex((item) => !busy.has(keyOf(item))) : 0;
      if (at < 0) { await new Promise((resume) => waiting.push(resume)); continue; }
      const [item] = queue.splice(at, 1);
      const key = keyOf ? keyOf(item) : null;
      if (keyOf) busy.add(key);
      try { await handle(item); } finally {
        busy.delete(key);
        const resumed = waiting;
        waiting = [];
        for (const resume of resumed) resume();
      }
    }
  };
  await Promise.all(Array.from({ length: workers }, worker));
}

const reset = (dir) => { removeTree(dir); mkdirSync(dir, { recursive: true }); };

// Git in a cell's workspace. After the session that repository is the agent's (its configuration can name commands
// for git to run), so git is confined like the checks and reads no configuration but the repository's own.
function git(cell, args, stdoutFile = null) {
  const wrapped = confine('git', [...GIT, ...args], { writable: cell.root, hide: hiddenDirs() });
  const env = { PATH: process.env.PATH, HOME: cell.root, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' };
  return run(wrapped.cmd, wrapped.args, { cwd: join(cell.root, cell.task.id), env, timeoutMs: 30_000, stdoutFile });
}

// Git output of any size, through a file: run() keeps only a bounded tail.
async function gitToFile(cell, file, args) {
  const fd = openSync(file, 'w');
  try { return (await git(cell, args, fd)).code === 0; } finally { closeSync(fd); }
}

// The starting repository as a git repository with one commit; returns that commit.
async function prepare(cell, workspace) {
  const { task, arm, root } = cell;
  const must = async (...args) => { const out = await git(cell, args); if (out.code !== 0) throw new Error(`git ${args[0]} failed: ${out.tail.trim()}`); };
  cpSync(join(task.dir, 'repo'), workspace, { recursive: true });
  await must('init', '-q');
  appendFileSync(join(workspace, '.git', 'info', 'exclude'), ['.claude/', ...(arm.setup ? arm.exclude : [])].map((p) => `${p}\n`).join(''));
  await must('add', '-A');
  await must('commit', '-q', '-m', 'baseline');
  const head = join(root, 'baseline.txt');
  if (!(await gitToFile(cell, head, ['rev-parse', 'HEAD']))) throw new Error('git rev-parse failed');
  const baseline = readFileSync(head, 'utf8').trim();
  if (arm.setup) {
    // The arm's own one-time repository setup, with a git identity it may require and a private configuration directory.
    await must('config', 'user.email', 'bench@example.invalid');
    await must('config', 'user.name', 'bench');
    mkdirSync(join(root, 'config'));
    const [cmd, ...args] = arm.setup.map((part) => part.replaceAll('$PLUGIN_DIR', arm.pluginDir ?? ''));
    await run(cmd, args, { cwd: workspace, env: { ...sessionEnv(), CLAUDE_CONFIG_DIR: join(root, 'config') }, timeoutMs: 60_000 });
  }
  return baseline;
}

// What the session changed against the baseline, or null when the agent left no repository to ask.
async function diffStats(cell, baseline) {
  const file = join(cell.root, 'numstat.txt');
  if ((await git(cell, ['add', '-A'])).code !== 0 || !(await gitToFile(cell, file, ['diff', '--cached', '--numstat', '--summary', baseline]))) return null;
  const stats = { files: 0, added: 0, removed: 0, testFiles: 0, newDocs: 0 };
  for (const line of readFileSync(file, 'utf8').split('\n').filter(Boolean)) {
    const created = /^ create mode \d+ (.*)$/.exec(line)?.[1]; // a --summary line; the others are "added<TAB>removed<TAB>file"
    if (created !== undefined) { if (/\.(md|txt|rst)$/i.test(created)) stats.newDocs += 1; continue; }
    const [added, removed, name] = line.split('\t');
    if (name === undefined) continue;
    stats.files += 1;
    stats.added += Number(added) || 0;
    stats.removed += Number(removed) || 0;
    if (/(^|\/)(tests?|spec|__tests__)\/|\.(test|spec)\.|_test\./.test(name)) stats.testFiles += 1;
  }
  return stats;
}

// One attempt at one cell. Returns { discard } for an infrastructure failure (nothing recorded, the transcript and
// the reason kept) or { record }. Whatever goes wrong while preparing, running or grading, the cell is recorded:
// a cell that vanished would be a failed session dropped.
async function runCell(cell, ctx) {
  const { task, arm, root } = cell;
  const workspace = join(root, task.id);
  const before = sleepMarks();
  const startedAt = new Date().toISOString();
  let attempt = 1; // transcripts are never overwritten, across invocations either
  const transcript = () => join(ctx.outDir, 'raw', `${cell.id}.attempt-${attempt}.jsonl`);
  while (existsSync(transcript())) attempt += 1;
  const record = {
    task: task.id, category: task.category, split: task.split, arm: arm.name, run: cell.index,
    model: ctx.model, effort: ctx.effort ?? 'default', cli: ctx.cli, pluginHash: arm.pluginHash ?? null, startedAt, attempt,
    wallMs: null, timedOut: false, session: null, activity: null, diff: null, confined: null, suiteGreen: null,
    checks: task.checks.map(({ id, kind }) => ({ id, kind, pass: false })), solved: false,
  };
  let stream = { utilization: null, rateLimited: false };
  try {
    reset(root);
    const baseline = await prepare(cell, workspace);
    const deny = denyRead({ root, arm: arm.name }, ctx);
    const settings = join(root, 'settings.json');
    writeFileSync(settings, JSON.stringify(sessionSettings(deny, arm.pluginDir), null, 2));
    const args = [
      '-p', arm.promptPrefix + task.prompt + arm.promptSuffix,
      '--setting-sources', 'project,local', '--strict-mcp-config', '--settings', settings,
      '--model', ctx.model, ...(ctx.effort ? ['--effort', ctx.effort] : []),
      '--permission-mode', 'acceptEdits', '--permission-prompts', 'none',
      '--no-session-persistence', '--tools', TOOLS,
      '--output-format', 'stream-json', '--verbose', '--include-hook-events',
      ...(arm.pluginDir ? ['--plugin-dir', arm.pluginDir] : []),
    ];
    const fd = openSync(transcript(), 'w');
    let session;
    try { session = await run('claude', args, { cwd: workspace, env: sessionEnv(), timeoutMs: (task.timeoutSec ?? 900) * 1000, stdoutFile: fd }); } finally { closeSync(fd); }

    stream = summarizeStream(readFileSync(transcript(), 'utf8'), { cwd: workspace, home: homedir(), own: [root, arm.pluginDir].filter(Boolean), runRoot: ctx.runRoot, deny });
    const reason = discardReason(session, stream, arm);
    if (reason) {
      const said = session.tail.trim().split('\n').at(-1).slice(0, 200);
      appendFileSync(join(ctx.outDir, 'errors.log'), `${startedAt} ${cell.id} attempt=${attempt} ${reason}${said ? ` | ${said}` : ''}\n`);
      return { discard: reason, utilization: stream.utilization, rateLimited: stream.rateLimited };
    }
    Object.assign(record, {
      wallMs: session.ms, timedOut: session.timedOut, session: sessionTotals(stream.result, session.timedOut),
      activity: { plugins: stream.plugins, sessionStart: stream.sessionStart, tools: stream.tools, skills: stream.skills, subagents: stream.subagents, stopBlocks: stream.stopBlocks, peeks: stream.peeks },
    });
    record.diff = await diffStats(cell, baseline);
    if (record.diff) await gitToFile(cell, join(ctx.outDir, 'raw', `${cell.id}.patch`), ['diff', '--cached', baseline]);
    const grade = await gradeWorkspace(task, workspace, { area: ctx.gradeArea });
    Object.assign(record, {
      confined: grade.confined,
      suiteGreen: grade.suite ? grade.suite.pass : null, // the project's own tests, as the agent left them
      checks: grade.checks.map(({ tail, ...check }) => check),
      solved: grade.solved,
    });
  } catch (error) {
    record.error = String(error?.message ?? error); // every check stays failed
  } finally {
    if (!ctx.keep) reset(root);
  }
  // A cell during which the machine slept measured the sleep as much as the session: it is discarded and run again.
  const after = sleepMarks();
  if (before && after && after.sleep !== before.sleep) {
    const reason = 'the machine slept during the cell';
    appendFileSync(join(ctx.outDir, 'errors.log'), `${startedAt} ${cell.id} attempt=${attempt} ${reason}\n`);
    const patch = join(ctx.outDir, 'raw', `${cell.id}.patch`); // kept beside its transcript, never taken for the record's
    if (existsSync(patch)) renameSync(patch, join(ctx.outDir, 'raw', `${cell.id}.attempt-${attempt}.slept.patch`));
    return { discard: reason, utilization: stream.utilization, rateLimited: false };
  }
  writeFileSync(join(ctx.outDir, `${cell.id}.json`), `${JSON.stringify(record, null, 2)}\n`);
  return { record, utilization: stream.utilization, rateLimited: false };
}

async function main() {
  const opt = parseArgs(process.argv.slice(2));
  if (!opt.out) throw new Error('--out <directory> is required');
  const tasks = selectTasks(opt.tasks ?? 'all');
  // A benchmark run never shrinks silently: a task this machine cannot grade stops the run.
  const missing = tasks.filter((task) => !available(task));
  if (missing.length) throw new Error(`this machine cannot grade: ${missing.map((t) => `${t.id} (needs: ${t.requires})`).join('; ')}. Name the tasks to run with --tasks.`);
  const runs = Number(opt.runs ?? 3);
  const concurrency = Number(opt.concurrency ?? 3);
  const maxUtilization = Number(opt['max-utilization'] ?? 0.6);
  mkdirSync(join(resolve(opt.out), 'raw'), { recursive: true });
  const cli = (spawnSync('claude', ['--version'], { encoding: 'utf8', env: sessionEnv() }).stdout ?? '').trim().split(' ')[0];
  if (!cli) throw new Error('"claude --version" printed nothing: is Claude Code on PATH?');
  // --run-root names the run's directory in advance, so that two invocations running side by side can each be
  // told (--deny) where the other one works.
  if (typeof opt['run-root'] === 'string') mkdirSync(opt['run-root'], { recursive: true });
  const runRoot = realpathSync(typeof opt['run-root'] === 'string' ? opt['run-root'] : mkdtempSync(join(tmpdir(), 'lfb-')));
  const cleanup = () => { killAll(); if (!opt.keep) removeTree(runRoot); };
  for (const [signal, code] of [['SIGINT', 130], ['SIGTERM', 143], ['SIGHUP', 129], ['SIGQUIT', 131]]) process.on(signal, () => { cleanup(); process.exit(code); });
  try {
    const arms = stagePlugins(loadArms(String(opt.arms ?? 'bare').split(',')), join(runRoot, 'plugins'));
    const ctx = {
      runRoot, outDir: realpathSync(resolve(opt.out)), gradeArea: join(runRoot, 'grade'), keep: !!opt.keep,
      model: opt.model ?? 'claude-sonnet-5-5', effort: typeof opt.effort === 'string' ? opt.effort : null, cli,
      hidden: hiddenDirs(), plugins: Object.fromEntries(arms.filter((arm) => arm.pluginDir).map((arm) => [arm.name, arm.pluginDir])),
    };
    ctx.results = [ctx.outDir];
    // Always denied: Claude Code's own session store, which holds the transcripts of the sessions that wrote the
    // tasks. --deny adds more (scratch directories, another invocation's run root).
    ctx.extra = [join(homedir(), '.claude', 'projects'), ...String(opt.deny ?? '').split(',').filter(Boolean).map((dir) => resolve(dir))];

    // Repetitions are the outer loop and arms rotate per task, so time-of-day effects spread evenly over arms.
    const cells = [];
    for (let index = 1; index <= runs; index += 1) {
      tasks.forEach((task, t) => {
        for (let a = 0; a < arms.length; a += 1) {
          const arm = arms[(a + t + index) % arms.length];
          const id = `${task.id}__${arm.name}__${index}`;
          if (!existsSync(join(ctx.outDir, `${id}.json`))) cells.push({ id, task, arm, index, root: join(runRoot, 'cells', id), tries: 0 });
        }
      });
    }
    // Every cell's directory exists before the first session starts, so each session can be denied all the others.
    ctx.cellRoots = cells.map((cell) => cell.root);
    for (const dir of [ctx.gradeArea, ...ctx.cellRoots]) mkdirSync(dir, { recursive: true });
    console.log(`${cells.length} cell(s) to run: ${tasks.length} task(s) x ${arms.length} arm(s) x ${runs} run(s), model ${ctx.model}, effort ${ctx.effort ?? 'default'}, Claude Code ${cli}, ${concurrency} at a time`);
    if (!mechanism()) console.log('WARNING: no sandbox on this machine (sandbox-exec or bwrap). Checks run the agents\' code UNCONFINED; records say "confined": false.');
    const since = sleepMarks();
    if (!since) console.log('WARNING: this machine does not say when it slept ("sysctl kern.sleeptime kern.waketime", macOS). A cell during which it sleeps is not discarded.');

    let stop = null;
    let done = 0;
    let unrecorded = 0;
    await drain(cells, concurrency, async (cell) => {
      // A session is not started on a machine already busy, but the wait ends: after ten minutes it starts anyway.
      // Nor on a machine that has just woken; the load is read again after such a wait.
      await rested(since);
      await quiet({ limit: Number(opt['max-load'] ?? cpus().length * 0.8), maxMs: 600_000, stepMs: 5000 });
      await rested(since);
      const out = await runCell(cell, ctx);
      done += 1;
      const util = out.utilization === null ? '' : ` | weekly limit ${(out.utilization * 100).toFixed(0)}%`;
      if (out.discard) {
        cell.tries += 1;
        const again = cell.tries <= RETRIES && !out.rateLimited;
        if (again) cells.push(cell); else unrecorded += 1;
        console.log(`[${done}] ${cell.id}: discarded (${out.discard}), ${again ? `retry ${cell.tries} of ${RETRIES} queued` : 'left for the next invocation'}${util}`);
      } else {
        const r = out.record;
        const outcome = r.error ? `ERROR ${r.error}` : r.solved ? 'SOLVED' : `failed ${r.checks.filter((c) => !c.pass).map((c) => c.id).join(',')}`;
        const cost = r.session ? `$${r.session.costUsd.toFixed(3)}` : r.timedOut ? 'timed out' : 'no session';
        console.log(`[${done}] ${cell.id}: ${outcome} | ${((r.wallMs ?? 0) / 1000).toFixed(0)}s | ${cost} | ${r.diff ? `+${r.diff.added}/-${r.diff.removed}` : 'no diff'}${util}`);
      }
      if (out.rateLimited) stop = 'the account is rate limited';
      else if (out.utilization !== null && out.utilization >= maxUtilization) stop = `usage limit utilization reached ${(out.utilization * 100).toFixed(0)}% (cap ${(maxUtilization * 100).toFixed(0)}%)`;
      if (stop) cells.length = 0;
      // Sessions of one task never overlap: the sandbox gives every session on this machine the same temp directory,
      // and two sessions that solve the same task reach for the same file names in it.
    }, (cell) => cell.task.id);
    if (opt.keep) console.log(`Kept ${runRoot}`);
    if (stop) { console.log(`Stopped early: ${stop}. Re-run the same command to resume.`); return 3; }
    if (unrecorded) { console.log(`${unrecorded} cell(s) were discarded ${RETRIES + 1} times and have no record (reasons in errors.log). Re-run the same command to try them again.`); return 3; }
    console.log('All cells done.');
    return 0;
  } finally {
    cleanup();
  }
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop())) {
  // After a failure the run's directory is gone, so nothing may go on: exit at once.
  main().then((code) => { process.exitCode = code; }, (error) => { console.error(error.message); process.exit(1); });
}
