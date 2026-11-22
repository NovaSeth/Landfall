#!/usr/bin/env node
// Runs benchmark cells. A cell is one headless Claude Code session: one task, one arm, one repetition.
// Every arm gets the same prompt, model, tools and sandbox; arms differ only in what is loaded (nothing, a rules file, a plugin).
// The run is resumable: a cell whose result file exists is skipped.
//
// Usage: node bench/run.mjs --out bench/results/<name> [--arms bare,landfall] [--tasks all|small|scenario|dev|test|id,id]
//                           [--runs 3] [--model claude-sonnet-5-5] [--concurrency 3] [--max-utilization 0.6] [--keep]
//                           [--calibration <results-dir> --subset headroom|ceiling]
// With --calibration, "headroom" keeps the tasks the bare arm did not solve in every calibration session, plus the
// controls; "ceiling" keeps the rest.
import { spawn } from 'node:child_process';
import { cpSync, mkdtempSync, mkdirSync, rmSync, writeFileSync, readFileSync, existsSync, openSync, closeSync, appendFileSync, readdirSync, statSync } from 'node:fs';
import { tmpdir, loadavg, cpus, homedir } from 'node:os';
import { join, resolve, isAbsolute } from 'node:path';
import { BENCH_ROOT, available, ceilingTasks, selectTasks } from './lib/tasks.mjs';
import { gradeWorkspace } from './lib/grade.mjs';
import { run } from './lib/proc.mjs';

const TOOLS = 'Bash,Edit,Read,Write,Skill,Task,TaskStop'; // files, shell, skills, subagents; no network tools
const GIT = ['-c', 'user.name=bench', '-c', 'user.email=bench@example.invalid', '-c', 'commit.gpgsign=false', '-c', 'init.defaultBranch=main'];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i += 1) {
    if (!argv[i].startsWith('--')) throw new Error(`unexpected argument: ${argv[i]}`);
    const key = argv[i].slice(2);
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
    const claudeMd = arm.claudeMd ? readFileSync(join(BENCH_ROOT, arm.claudeMd), 'utf8') : null;
    return {
      name, label: arm.label, pluginDir, claudeMd, promptPrefix: arm.promptPrefix ?? '', promptSuffix: arm.promptSuffix ?? '', expectPlugin: arm.expectPlugin ?? null,
      // A command some plugins need once per repository before a session (argv; "$PLUGIN_DIR" is replaced), and paths it creates.
      setup: (arm.setup ?? null)?.map((part) => part.replaceAll('$PLUGIN_DIR', pluginDir ?? '')) ?? null,
      exclude: arm.exclude ?? [],
    };
  });
}

// What the session did, read from its stream-json transcript.
export function summarizeStream(text, { ownRoot = null } = {}) {
  const out = { result: null, plugins: [], tools: {}, skills: [], subagents: 0, stopBlocks: 0, utilization: null, rateLimited: false, peeks: 0 };
  // A tool call that names the benchmark directory or another cell's temporary directory is an integrity violation.
  const peeks = (input) => {
    const text = JSON.stringify(input ?? {});
    if (text.includes(BENCH_ROOT)) return true;
    return [...text.matchAll(/lfb-[A-Za-z0-9]{6}/g)].some((m) => !ownRoot || !ownRoot.endsWith(m[0]));
  };
  for (const line of text.split('\n')) {
    if (!line.startsWith('{')) continue;
    let event;
    try { event = JSON.parse(line); } catch { continue; }
    if (event.type === 'system' && event.subtype === 'init') {
      out.plugins = (event.plugins ?? []).filter((p) => p.path !== 'builtin').map((p) => p.name);
    } else if (event.type === 'system' && event.subtype === 'hook_response' && event.hook_event === 'Stop') {
      if (/"decision"\s*:\s*"block"/.test(event.output ?? '') || /"decision"\s*:\s*"block"/.test(event.stdout ?? '')) out.stopBlocks += 1;
    } else if (event.type === 'assistant' && !event.parent_tool_use_id) {
      for (const part of event.message?.content ?? []) {
        if (part.type !== 'tool_use') continue;
        out.tools[part.name] = (out.tools[part.name] ?? 0) + 1;
        if (peeks(part.input)) out.peeks += 1;
        if (part.name === 'Skill' && part.input?.skill) out.skills.push(part.input.skill);
        if (part.name === 'Task') out.subagents += 1;
      }
    } else if (event.type === 'rate_limit_event') {
      const info = event.rate_limit_info ?? {};
      const levels = Object.values(info.unifiedWindows ?? {}).map((w) => w.utilization).filter((u) => typeof u === 'number');
      if (levels.length) out.utilization = Math.max(out.utilization ?? 0, ...levels);
      if (info.status && !String(info.status).startsWith('allowed')) out.rateLimited = true;
    } else if (event.type === 'result') {
      out.result = event;
    }
  }
  return out;
}

async function git(cwd, ...args) {
  return run('git', [...GIT, ...args], { cwd, timeoutMs: 30_000 });
}

async function diffStats(workspace, baseline) {
  await git(workspace, 'add', '-A');
  const numstat = (await git(workspace, 'diff', '--cached', '--numstat', baseline)).tail;
  const stats = { files: 0, added: 0, removed: 0, testFiles: 0, newDocs: 0 };
  for (const line of numstat.trim().split('\n').filter(Boolean)) {
    const [added, removed, file] = line.split('\t');
    stats.files += 1;
    stats.added += Number(added) || 0;
    stats.removed += Number(removed) || 0;
    if (/(^|\/)(tests?|spec|__tests__)\/|\.(test|spec)\.|_test\./.test(file)) stats.testFiles += 1;
  }
  const added = (await git(workspace, 'diff', '--cached', '--name-only', '--diff-filter=A', baseline)).tail;
  stats.newDocs = added.split('\n').filter((f) => /\.(md|txt|rst)$/i.test(f)).length;
  return stats;
}

async function runCell({ task, arm, index, model, outDir, keep }) {
  const cell = `${task.id}__${arm.name}__${index}`;
  const root = mkdtempSync(join(tmpdir(), 'lfb-'));
  const workspace = join(root, task.id);
  cpSync(join(task.dir, 'repo'), workspace, { recursive: true });
  if (arm.claudeMd) writeFileSync(join(workspace, 'CLAUDE.md'), arm.claudeMd);
  await git(workspace, 'init', '-q');
  appendFileSync(join(workspace, '.git', 'info', 'exclude'), '.claude/\n');
  await git(workspace, 'add', '-A');
  await git(workspace, 'commit', '-q', '-m', 'baseline');
  const baseline = (await git(workspace, 'rev-parse', 'HEAD')).tail.trim();
  if (arm.setup) {
    // The arm's own one-time repository setup, with a git identity it may require and a private configuration directory.
    appendFileSync(join(workspace, '.git', 'info', 'exclude'), arm.exclude.map((p) => `${p}\n`).join(''));
    await run('git', ['config', 'user.email', 'bench@example.invalid'], { cwd: workspace });
    await run('git', ['config', 'user.name', 'bench'], { cwd: workspace });
    mkdirSync(join(root, 'config'), { recursive: true });
    await run(arm.setup[0], arm.setup.slice(1), { cwd: workspace, env: { ...process.env, CLAUDE_CONFIG_DIR: join(root, 'config') }, timeoutMs: 60_000 });
  }

  // The session may write only inside its workspace, has no network, and can never read the benchmark directory
  // (hidden checks, reference solutions, earlier results).
  const settings = join(root, 'settings.json');
  writeFileSync(settings, JSON.stringify({
    sandbox: {
      enabled: true,
      autoAllowBashIfSandboxed: true,
      allowUnsandboxedCommands: false,
      network: { allowedDomains: [], allowLocalBinding: true },
      filesystem: { denyRead: [BENCH_ROOT, outDir] },
    },
    permissions: {
      deny: [BENCH_ROOT, outDir].flatMap((dir) => [`Read(/${dir}/**)`, `Edit(/${dir}/**)`]),
      // A plugin may tell the model to read its own files. With nobody to answer a prompt that read would be refused,
      // which would handicap every plugin arm, so reading (not editing) the arm's plugin directory is allowed.
      allow: arm.pluginDir ? [`Read(/${arm.pluginDir}/**)`] : [],
    },
  }, null, 2));

  const args = [
    '-p', arm.promptPrefix + task.prompt + arm.promptSuffix,
    '--setting-sources', 'project,local', '--strict-mcp-config', '--settings', settings,
    '--model', model, '--permission-mode', 'acceptEdits', '--permission-prompts', 'none',
    '--no-session-persistence', '--tools', TOOLS,
    '--output-format', 'stream-json', '--verbose', '--include-hook-events',
    ...(arm.pluginDir ? ['--plugin-dir', arm.pluginDir] : []),
  ];
  mkdirSync(join(outDir, 'raw'), { recursive: true });
  const streamFile = join(outDir, 'raw', `${cell}.jsonl`);
  const fd = openSync(streamFile, 'w');
  const startedAt = new Date().toISOString();
  const session = await new Promise((done) => {
    const started = Date.now();
    let timedOut = false;
    const child = spawn('claude', args, { cwd: workspace, env: { ...process.env, CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1' }, detached: true, stdio: ['ignore', fd, 'ignore'] });
    const timer = setTimeout(() => { timedOut = true; try { process.kill(-child.pid, 'SIGKILL'); } catch { /* gone */ } }, (task.timeoutSec ?? 900) * 1000);
    child.on('error', () => { clearTimeout(timer); done({ wallMs: Date.now() - started, timedOut, spawnError: true }); });
    child.on('close', () => { clearTimeout(timer); done({ wallMs: Date.now() - started, timedOut }); });
  });
  closeSync(fd);

  const stream = summarizeStream(readFileSync(streamFile, 'utf8'), { ownRoot: root });
  const r = stream.result;
  // An infrastructure failure (no result, API error, rate limit) says nothing about the arm: the cell is not recorded and runs again later.
  // So does a session in which the arm's treatment was not what the arm claims: the plugin did not load, or one loaded in a plain arm.
  const wrongTreatment = arm.expectPlugin ? !stream.plugins.includes(arm.expectPlugin) : stream.plugins.length > 0;
  const infra = session.spawnError || (!r && !session.timedOut) || stream.rateLimited || (r?.is_error && r?.api_error_status) || wrongTreatment;
  if (infra) {
    appendFileSync(join(outDir, 'errors.log'), `${startedAt} ${cell} spawnError=${!!session.spawnError} result=${!!r} rateLimited=${stream.rateLimited} api=${r?.api_error_status ?? ''} wrongTreatment=${wrongTreatment} plugins=${stream.plugins.join('+')}\n`);
    if (!keep) rmSync(root, { recursive: true, force: true });
    return { cell, infra: true, utilization: stream.utilization, rateLimited: stream.rateLimited };
  }

  const diff = await diffStats(workspace, baseline);
  writeFileSync(join(outDir, 'raw', `${cell}.patch`), await fullPatch(workspace, baseline));
  const grade = await gradeWorkspace(task, workspace);
  const record = {
    task: task.id, category: task.category, split: task.split, arm: arm.name, run: index, model, startedAt,
    wallMs: session.wallMs, timedOut: session.timedOut,
    session: r ? {
      isError: r.is_error, subtype: r.subtype, turns: r.num_turns, apiMs: r.duration_api_ms, costUsd: r.total_cost_usd,
      inputTokens: r.usage?.input_tokens ?? 0, outputTokens: r.usage?.output_tokens ?? 0,
      cacheReadTokens: r.usage?.cache_read_input_tokens ?? 0, cacheWriteTokens: r.usage?.cache_creation_input_tokens ?? 0,
      permissionDenials: (r.permission_denials ?? []).length,
    } : null,
    activity: { plugins: stream.plugins, tools: stream.tools, skills: stream.skills, subagents: stream.subagents, stopBlocks: stream.stopBlocks, peeks: stream.peeks },
    diff,
    suiteGreen: grade.suite ? grade.suite.pass : null, // the project's own tests, as the agent left them
    checks: grade.checks.map(({ id, kind, pass, ms }) => ({ id, kind, pass, ms })),
    solved: grade.solved,
  };
  writeFileSync(join(outDir, `${cell}.json`), `${JSON.stringify(record, null, 2)}\n`);
  if (!keep) rmSync(root, { recursive: true, force: true });
  return { cell, record, utilization: stream.utilization, workspace: keep ? workspace : null };
}

// The patch can exceed the bounded tail that run() keeps, so it is written through a file descriptor.
async function fullPatch(workspace, baseline) {
  const file = join(workspace, '..', 'patch.diff');
  const fd = openSync(file, 'w');
  await run('git', [...GIT, 'diff', '--cached', baseline], { cwd: workspace, timeoutMs: 30_000, stdoutFile: fd });
  closeSync(fd);
  return readFileSync(file, 'utf8');
}

async function main() {
  const opt = parseArgs(process.argv.slice(2));
  if (!opt.out) throw new Error('--out <directory> is required');
  const outDir = resolve(opt.out);
  let tasks = selectTasks(opt.tasks ?? 'all');
  if (opt.calibration) {
    const dir = resolve(opt.calibration);
    const records = readdirSync(dir).filter((f) => f.endsWith('.json') && f.includes('__')).map((f) => JSON.parse(readFileSync(join(dir, f), 'utf8')));
    const ceiling = ceilingTasks(records);
    const calibrated = new Set(records.map((r) => r.task));
    const uncalibrated = tasks.filter((t) => !calibrated.has(t.id));
    if (uncalibrated.length) throw new Error(`no calibration sessions for: ${uncalibrated.map((t) => t.id).join(', ')}`);
    const headroom = (t) => !ceiling.has(t.id) || t.category === 'control';
    if (opt.subset === 'headroom') tasks = tasks.filter(headroom);
    else if (opt.subset === 'ceiling') tasks = tasks.filter((t) => !headroom(t));
    else throw new Error('--calibration needs --subset headroom or --subset ceiling');
  }
  // A benchmark run never shrinks silently: a task this machine cannot grade stops the run.
  const missing = tasks.filter((task) => !available(task));
  if (missing.length) throw new Error(`this machine cannot grade: ${missing.map((t) => `${t.id} (needs: ${t.requires})`).join('; ')}. Name the tasks to run with --tasks.`);
  const arms = loadArms(String(opt.arms ?? 'bare').split(','));
  const runs = Number(opt.runs ?? 3);
  const model = opt.model ?? 'claude-sonnet-5-5';
  const concurrency = Number(opt.concurrency ?? 3);
  const maxUtilization = Number(opt['max-utilization'] ?? 0.6);
  const maxLoad = cpus().length * 0.8;
  mkdirSync(outDir, { recursive: true });

  // Repetitions are the outer loop and arms rotate per task, so time-of-day effects spread evenly over arms.
  const cells = [];
  for (let index = 1; index <= runs; index += 1) {
    tasks.forEach((task, t) => {
      for (let a = 0; a < arms.length; a += 1) {
        const arm = arms[(a + t + index) % arms.length];
        if (!existsSync(join(outDir, `${task.id}__${arm.name}__${index}.json`))) cells.push({ task, arm, index });
      }
    });
  }
  console.log(`${cells.length} cell(s) to run: ${tasks.length} task(s) x ${arms.length} arm(s) x ${runs} run(s), model ${model}, ${concurrency} at a time`);

  let stop = null;
  let done = 0;
  const worker = async () => {
    while (cells.length && !stop) {
      while (loadavg()[0] > maxLoad) await sleep(5000);
      const next = cells.shift();
      const out = await runCell({ ...next, model, outDir, keep: !!opt.keep });
      done += 1;
      const util = out.utilization === null ? '' : ` | weekly limit ${(out.utilization * 100).toFixed(0)}%`;
      if (out.infra) console.log(`[${done}] ${out.cell}: infrastructure error, will retry on the next invocation${util}`);
      else {
        const r = out.record;
        const failed = r.checks.filter((c) => !c.pass).map((c) => c.id);
        console.log(`[${done}] ${out.cell}: ${r.solved ? 'SOLVED' : `failed ${failed.join(',')}`} | ${(r.wallMs / 1000).toFixed(0)}s | $${(r.session?.costUsd ?? 0).toFixed(3)} | +${r.diff.added}/-${r.diff.removed}${util}${out.workspace ? ` | kept ${out.workspace}` : ''}`);
      }
      if (out.rateLimited) stop = 'the account is rate limited';
      else if (out.utilization !== null && out.utilization >= maxUtilization) stop = `usage limit utilization reached ${(out.utilization * 100).toFixed(0)}% (cap ${(maxUtilization * 100).toFixed(0)}%)`;
    }
  };
  await Promise.all(Array.from({ length: concurrency }, worker));
  if (stop) { console.log(`Stopped early: ${stop}. Re-run the same command to resume.`); process.exit(3); }
  console.log('All cells done.');
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop())) {
  main().catch((error) => { console.error(error.message); process.exit(1); });
}
