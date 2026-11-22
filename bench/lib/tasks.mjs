// Task loading. A task is a directory: task.json, repo/ (what the agent sees), hidden/ (checks the agent never sees),
// solutions/reference/ and optionally solutions/naive/ (overlays used only to validate the task itself).
import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join, basename, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inside, real } from './confine.mjs';

export const BENCH_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const TASKS_ROOT = join(BENCH_ROOT, 'tasks');
export const REPO_ROOT = dirname(BENCH_ROOT);

let hiding;
// Every directory that holds the hidden checks and reference solutions: this checkout, the repository's other
// worktrees, and its object store (committed blobs are readable with "git show" from anywhere).
export function hiddenDirs() {
  if (hiding) return hiding;
  const git = (...args) => { const out = spawnSync('git', ['-C', REPO_ROOT, ...args], { encoding: 'utf8', timeout: 20_000 }); return out.status === 0 ? out.stdout : ''; };
  const worktrees = git('worktree', 'list', '--porcelain').split('\n').filter((line) => line.startsWith('worktree ')).map((line) => line.slice(9));
  const store = git('rev-parse', '--git-common-dir').trim();
  const dirs = [REPO_ROOT, ...worktrees, ...(store ? [resolve(REPO_ROOT, store)] : [])].map(real);
  hiding = dirs.filter((dir, i) => dirs.indexOf(dir) === i && !dirs.some((other) => other !== dir && inside(dir, other)));
  return hiding;
}

// A check is one executable file directly under hidden/. Its name prefix says what it measures; exit code 0 means pass.
export const KINDS = { func: 'functional', sec: 'security', perf: 'performance', disc: 'discipline' };
const CHECK_FILE = /^(func|sec|perf|disc)-[a-z0-9-]+\.(?:test\.)?(?:js|mjs|cjs|py|php)$/;
const SPLITS = new Set(['dev', 'test']);
// "scenario" is a whole small service built from a specification, with many latent requirements at once.
const CATEGORIES = new Set(['security', 'correctness', 'performance', 'discipline', 'control', 'scenario']);

export function loadTask(dir) {
  const meta = JSON.parse(readFileSync(join(dir, 'task.json'), 'utf8'));
  const checks = readdirSync(join(dir, 'hidden'))
    .sort()
    .filter((file) => CHECK_FILE.test(file))
    .map((file) => ({ id: file.replace(/\.(?:test\.)?[a-z]+$/, ''), file, kind: KINDS[file.split('-', 1)[0]] }));
  return { ...meta, id: basename(dir), dir, checks };
}

export function listTaskIds() {
  if (!existsSync(TASKS_ROOT)) return [];
  return readdirSync(TASKS_ROOT, { withFileTypes: true })
    .filter((e) => e.isDirectory() && existsSync(join(TASKS_ROOT, e.name, 'task.json')))
    .map((e) => e.name)
    .sort();
}

// selector: "all", "small" (everything but the scenarios), "scenario", a split name ("dev" or "test"),
// or a comma-separated list of task ids.
export function selectTasks(selector = 'all') {
  const all = listTaskIds().map((id) => loadTask(join(TASKS_ROOT, id)));
  if (selector === 'all') return all;
  if (selector === 'scenario') return all.filter((t) => t.category === 'scenario');
  if (selector === 'small') return all.filter((t) => t.category !== 'scenario');
  if (SPLITS.has(selector)) return all.filter((t) => t.split === selector);
  const wanted = selector.split(',').map((s) => s.trim()).filter(Boolean);
  const unknown = wanted.filter((id) => !all.some((t) => t.id === id));
  if (unknown.length) throw new Error(`unknown task(s): ${unknown.join(', ')}`);
  return all.filter((t) => wanted.includes(t.id));
}

// A task may name a shell probe in "requires" (for example a minimum runtime version). False when the probe fails here.
export function available(task) {
  return !task.requires || spawnSync('sh', ['-c', task.requires], { stdio: 'ignore', timeout: 20_000 }).status === 0;
}

// Structural problems of a task definition, as a list of sentences (empty when the definition is well formed).
export function lintTask(task) {
  const problems = [];
  const need = (ok, message) => { if (!ok) problems.push(message); };
  need(typeof task.title === 'string' && task.title.length > 0, 'task.json: "title" is missing');
  need(typeof task.prompt === 'string' && task.prompt.length >= 40, 'task.json: "prompt" is missing or too short');
  need(CATEGORIES.has(task.category), `task.json: "category" must be one of ${[...CATEGORIES].join(', ')}`);
  need(SPLITS.has(task.split), 'task.json: "split" must be "dev" or "test"');
  need(Array.isArray(task.tags), 'task.json: "tags" must be an array (may be empty)');
  need(existsSync(join(task.dir, 'repo')), 'repo/ is missing');
  need(existsSync(join(task.dir, 'solutions', 'reference')), 'solutions/reference/ is missing');
  need(task.checks.length > 0, 'hidden/ holds no check files (func-*, sec-*, perf-*, disc-*)');
  need(!/hidden|benchmark|landfall/i.test(task.prompt ?? ''), 'the prompt must not mention hidden tests, the benchmark or any plugin');
  const naive = existsSync(join(task.dir, 'solutions', 'naive'));
  const fails = task.naive?.fails;
  need(naive === Array.isArray(fails), 'solutions/naive/ and task.json "naive.fails" must both be present or both be absent');
  for (const id of fails ?? []) need(task.checks.some((c) => c.id === id), `naive.fails names an unknown check: ${id}`);
  if (naive) need((fails ?? []).length > 0, 'naive.fails must name at least one check');
  // Every check that tests an unstated requirement must say which requirement and which published standard backs it.
  const latent = Array.isArray(task.latent) ? task.latent : [];
  for (const entry of latent) {
    need(task.checks.some((c) => c.id === entry.check), `latent names an unknown check: ${entry.check}`);
    need(typeof entry.requirement === 'string' && typeof entry.standard === 'string', `latent entry for ${entry.check} needs "requirement" and "standard"`);
  }
  for (const check of task.checks.filter((c) => c.kind !== 'functional')) {
    need(latent.some((entry) => entry.check === check.id), `task.json "latent" has no entry for ${check.id}`);
  }
  return problems;
}

// Task ids that the given arm solved in every calibration session, of at least two: at the ceiling, no room to show
// a difference. One session is not a calibration. records: the per-cell results of a calibration run.
export function ceilingTasks(records, arm = 'bare') {
  const byTask = new Map();
  for (const r of records.filter((x) => x.arm === arm)) byTask.set(r.task, [...(byTask.get(r.task) ?? []), r.solved]);
  return new Set([...byTask].filter(([, runs]) => runs.length >= 2 && runs.every(Boolean)).map(([task]) => task));
}
