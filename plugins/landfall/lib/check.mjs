// The gate. One definition of done, the same in the agent loop, a git hook and CI:
// the project's own test, lint and type-check commands pass, and the diff shows no near-certain defect.
// Stateless apart from one receipt file that lets the Stop hook see that the gate ran on exactly this state.
import { spawn } from 'node:child_process';
import { GitError, changedPaths, diffOf, repo, resolveBase, stateOf, withSnapshot } from './git.mjs';
import { commands, loadConfig } from './detect.mjs';
import { inspect } from './hygiene.mjs';
import { isDoc, printable } from './paths.mjs';
import { logEvent, receiptFile, writeJson } from './store.mjs';

const GATES = ['test', 'lint', 'typecheck'];
const TAIL_CHARS = 6000;
const DRAIN_MS = 2000;
const SIGNALS = { SIGHUP: 129, SIGINT: 130, SIGTERM: 143 };
const running = new Set(); // one kill function per command that is running now

// Runs a project command through the shell (it is the project's own configuration, like an npm script).
function runCommand(cmd, { cwd, timeoutMs, verbose }) {
  return new Promise((done) => {
    const started = Date.now();
    let tail = '';
    let timedOut = false;
    let drain;
    // CI=true keeps test runners out of watch mode. NODE_TEST_CONTEXT is dropped because a "node --test" started under
    // another node:test run reports to its parent and exits 0 even when its tests fail.
    const { NODE_TEST_CONTEXT, ...inherited } = process.env;
    // detached: the command leads a process group of its own, so everything it started can be killed with it.
    const child = spawn('sh', ['-c', cmd], { cwd, detached: true, stdio: ['ignore', 'pipe', 'pipe'], env: { ...inherited, CI: process.env.CI ?? 'true' } });
    const kill = () => { try { process.kill(-child.pid, 'SIGKILL'); } catch { /* gone */ } };
    const settle = (ok, said = tail) => {
      clearTimeout(timer);
      clearTimeout(drain);
      running.delete(kill);
      child.stdout.destroy();
      child.stderr.destroy();
      done({ ok: ok && !timedOut, ms: Date.now() - started, timedOut, tail: said });
    };
    const keep = (chunk) => { if (verbose) process.stderr.write(chunk); tail = (tail + chunk).slice(-TAIL_CHARS); };
    const timer = setTimeout(() => { timedOut = true; kill(); }, timeoutMs);
    running.add(kill);
    child.stdout.on('data', keep);
    child.stderr.on('data', keep);
    child.on('error', (error) => settle(false, String(error.message)));
    // The command's own exit decides. Something it left in the background may hold the pipes open for as long as it
    // lives, so the rest of the output gets a moment to arrive and no more.
    child.on('exit', (code) => {
      drain = setTimeout(() => settle(code === 0), DRAIN_MS);
      child.on('close', () => settle(code === 0));
    });
  });
}

// An interrupted gate takes its commands with it: they run in their own process groups and would otherwise live on.
function interrupt(signal) {
  for (const kill of running) kill();
  process.exit(SIGNALS[signal]);
}

// Returns the result, or { problems } when the gate could not run: bad configuration, a bad --base or --since, or git
// failing to show the change. Inside a repository a change that cannot be read is never a pass.
// base: "what this branch added" to that ref (from the merge base). since: everything since exactly that commit.
export async function check(options = {}) {
  // In place for the whole run, not only around the commands: a signal then never ends the process between a
  // snapshot and the removal of its temporary files.
  for (const signal of Object.keys(SIGNALS)) process.on(signal, interrupt);
  try {
    return await gate(options);
  } catch (error) {
    if (!(error instanceof GitError)) throw error;
    return { problems: [`could not inspect the change: ${error.message}`] };
  } finally {
    for (const signal of Object.keys(SIGNALS)) process.off(signal, interrupt);
  }
}

async function gate({ cwd = process.cwd(), base = 'HEAD', since, strict = false, verbose = false }) {
  const started = Date.now();
  const r = repo(cwd);
  const root = r?.root ?? cwd;
  const { config, problems } = loadConfig(root);
  if (problems.length) return { problems };
  const cmds = commands(root, config);
  const timeoutMs = (config.timeoutSec ?? 600) * 1000;
  const from = r ? resolveBase(root, since ?? base, since !== undefined) : null;
  if (r && !from) return { problems: [`${since === undefined ? `--base ${base}` : `--since ${since}`}: not a commit or tree in this repository`] };

  // A change that touches only documentation cannot break the build: the commands are skipped, the diff is still inspected.
  const before = r ? withSnapshot(r, (tree, run) => changedPaths(run, from.from, tree)) : [];
  const docsOnly = before.length > 0 && before.every((c) => isDoc(c.path, config.docs));

  const gates = [];
  for (const { gate: name, command } of [...GATES.map((g) => ({ gate: g, command: cmds[g] })), ...cmds.extra.map((c) => ({ gate: c.gate, command: c }))]) {
    if (!command) gates.push({ gate: name, status: 'none' });
    else if (docsOnly) gates.push({ gate: name, status: 'skip', cmd: command.cmd });
    else {
      const out = await runCommand(command.cmd, { cwd: root, timeoutMs, verbose });
      gates.push({ gate: name, status: out.ok ? 'pass' : 'fail', cmd: command.cmd, from: command.from, ms: out.ms, timedOut: out.timedOut, tail: out.ok ? '' : out.tail });
    }
  }

  // Read after the commands ran, so files they generate are part of what the receipt describes. The state id is taken
  // before the content: if a file changes in between, the receipt names a state that is gone and the Stop hook asks again.
  const state = r ? stateOf(r) : null;
  const { changes, added, removed } = r ? withSnapshot(r, (tree, run) => diffOf(run, from.from, tree)) : { changes: [], added: [], removed: [] };
  const findings = inspect({ changes, added, removed, docs: config.docs });

  const pass = !gates.some((g) => g.status === 'fail') && !findings.some((f) => f.level === 'fail') && !(strict && findings.length > 0);
  const result = { pass, state: state?.id ?? null, base: from?.base ?? null, against: from?.label ?? null, gates, findings, files: changes.length, added: added.length, removed: removed.length, nested: state?.nested ?? [], inRepo: !!r, ms: Date.now() - started };
  if (r) {
    // Without a state id, or without a receipt on disk, the gate still reports; the Stop hook will ask for it again.
    try { if (state) writeJson(receiptFile(r.dataDir), { state: state.id, base: from.base, pass, at: new Date().toISOString() }); } catch { /* reported above */ }
    logEvent(r.dataDir, { event: 'check', pass, ms: result.ms, gates: Object.fromEntries(gates.map((g) => [g.gate, g.status])), fails: findings.filter((f) => f.level === 'fail').length, warns: findings.filter((f) => f.level === 'warn').length });
  }
  return result;
}

export function render(result) {
  if (result.problems) return `${result.problems.map((p) => `landfall: ${p}`).join('\n')}\n`;
  const out = ['landfall check'];
  for (const g of result.gates) {
    const time = g.ms === undefined ? '' : `  (${(g.ms / 1000).toFixed(1)} s)`;
    const what = g.status === 'none' ? (g.gate === 'test' ? 'no test command found: name one in landfall.json' : 'not configured')
      : g.status === 'skip' ? 'skipped: only documentation changed'
      : `${g.cmd}${time}${g.timedOut ? '  TIMED OUT' : ''}`;
    out.push(`  ${g.gate.padEnd(10)} ${g.status.padEnd(5)} ${what}`);
    if (g.status === 'fail') for (const line of g.tail.trimEnd().split('\n').slice(-30)) out.push(`      ${line}`);
  }
  if (result.inRepo) out.push(`  ${'changes'.padEnd(10)} ${String(result.files).padEnd(5)} file(s), +${result.added} -${result.removed} against ${result.against}`);
  else out.push('  changes    none  not a git repository: the diff was not inspected');
  if (result.nested.length) out.push(`  ${'nested'.padEnd(10)} ${String(result.nested.length).padEnd(5)} repositories inside this one were not inspected (run landfall check in each): ${result.nested.map(printable).join(', ')}`);
  for (const f of result.findings) {
    const where = f.path ? `${f.path}${f.line ? `:${f.line}` : ''}: ` : '';
    out.push(`  ${f.level === 'fail' ? 'FAIL' : 'note'}  ${printable(where + f.message)}`);
  }
  const notes = result.findings.filter((f) => f.level === 'warn').length;
  out.push(result.pass ? `PASS${notes ? ` with ${notes} note(s): address each one or say why it stands` : ''}` : 'FAIL');
  return `${out.join('\n')}\n`;
}
