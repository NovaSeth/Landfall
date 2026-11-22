// The gate. One definition of done, the same in the agent loop, a git hook and CI:
// the project's own test, lint and type-check commands pass, and the diff shows no near-certain defect.
// Stateless apart from one receipt file that lets the Stop hook see that the gate ran on exactly this code.
import { spawn } from 'node:child_process';
import { EMPTY_TREE, changedPaths, diffLines, repo, resolveBase, treeId } from './git.mjs';
import { commands, loadConfig } from './detect.mjs';
import { inspect } from './hygiene.mjs';
import { isDoc } from './paths.mjs';
import { logEvent, receiptFile, writeJson } from './store.mjs';

const GATES = ['test', 'lint', 'typecheck'];
const TAIL_CHARS = 6000;

// Runs a project command through the shell (it is the project's own configuration, like an npm script).
function runCommand(cmd, { cwd, timeoutMs, verbose }) {
  return new Promise((done) => {
    const started = Date.now();
    let tail = '';
    let timedOut = false;
    // CI=true keeps test runners out of watch mode. NODE_TEST_CONTEXT is dropped because a "node --test" started under
    // another node:test run reports to its parent and exits 0 even when its tests fail.
    const { NODE_TEST_CONTEXT, ...inherited } = process.env;
    const child = spawn('sh', ['-c', cmd], { cwd, detached: true, stdio: ['ignore', 'pipe', 'pipe'], env: { ...inherited, CI: process.env.CI ?? 'true' } });
    const keep = (chunk) => { if (verbose) process.stderr.write(chunk); tail = (tail + chunk).slice(-TAIL_CHARS); };
    const timer = setTimeout(() => { timedOut = true; try { process.kill(-child.pid, 'SIGKILL'); } catch { /* gone */ } }, timeoutMs);
    child.stdout.on('data', keep);
    child.stderr.on('data', keep);
    child.on('error', (error) => { clearTimeout(timer); done({ ok: false, ms: Date.now() - started, timedOut, tail: String(error.message) }); });
    child.on('close', (code) => { clearTimeout(timer); done({ ok: code === 0 && !timedOut, ms: Date.now() - started, timedOut, tail }); });
  });
}

export async function check({ cwd = process.cwd(), base = 'HEAD', strict = false, verbose = false } = {}) {
  const started = Date.now();
  const r = repo(cwd);
  const root = r?.root ?? cwd;
  const { config, problems } = loadConfig(root);
  if (problems.length) return { usage: problems };
  const cmds = commands(root, config);
  const timeoutMs = (config.timeoutSec ?? 600) * 1000;

  const baseTree = r ? resolveBase(root, base) ?? (base === 'HEAD' ? EMPTY_TREE : null) : null;
  if (r && baseTree === null) return { usage: [`--base ${base}: not a commit or tree in this repository`] };
  const before = r ? changedPaths(root, baseTree, treeId(r) ?? baseTree) ?? [] : [];
  // A change that touches only documentation cannot break the build: the commands are skipped, the diff is still inspected.
  const docsOnly = before.length > 0 && before.every((c) => isDoc(c.path, config.docs));

  const gates = [];
  for (const { gate, command } of [...GATES.map((g) => ({ gate: g, command: cmds[g] })), ...cmds.extra.map((c) => ({ gate: c.gate, command: c }))]) {
    if (!command) gates.push({ gate, status: 'none' });
    else if (docsOnly) gates.push({ gate, status: 'skip', cmd: command.cmd });
    else {
      const out = await runCommand(command.cmd, { cwd: root, timeoutMs, verbose });
      gates.push({ gate, status: out.ok ? 'pass' : 'fail', cmd: command.cmd, from: command.from, ms: out.ms, timedOut: out.timedOut, tail: out.ok ? '' : out.tail });
    }
  }

  // The tree is read after the commands ran, so files they generate are part of the state the receipt describes.
  const tree = r ? treeId(r) : null;
  const changes = r && tree ? changedPaths(root, baseTree, tree) ?? [] : [];
  const lines = r && tree ? diffLines(root, baseTree, tree) ?? { added: [], removed: [] } : { added: [], removed: [] };
  const findings = inspect({ changes, added: lines.added, removed: lines.removed, docs: config.docs });

  const pass = !gates.some((g) => g.status === 'fail') && !findings.some((f) => f.level === 'fail') && !(strict && findings.length > 0);
  const result = { pass, tree, base, gates, findings, files: changes.length, added: lines.added.length, removed: lines.removed.length, inRepo: !!r, ms: Date.now() - started };
  if (r && tree) {
    try { writeJson(receiptFile(r.dataDir), { tree, pass, at: new Date().toISOString() }); } catch { /* read-only git directory: the gate still reports */ }
    logEvent(r.dataDir, { event: 'check', pass, ms: result.ms, gates: Object.fromEntries(gates.map((g) => [g.gate, g.status])), fails: findings.filter((f) => f.level === 'fail').length, warns: findings.filter((f) => f.level === 'warn').length });
  }
  return result;
}

export function render(result) {
  if (result.usage) return `${result.usage.map((p) => `landfall: ${p}`).join('\n')}\n`;
  const out = ['landfall check'];
  for (const g of result.gates) {
    const time = g.ms === undefined ? '' : `  (${(g.ms / 1000).toFixed(1)} s)`;
    const what = g.status === 'none' ? (g.gate === 'test' ? 'no test command found: name one in landfall.json' : 'not configured')
      : g.status === 'skip' ? 'skipped: only documentation changed'
      : `${g.cmd}${time}${g.timedOut ? '  TIMED OUT' : ''}`;
    out.push(`  ${g.gate.padEnd(10)} ${g.status.padEnd(5)} ${what}`);
    if (g.status === 'fail') for (const line of g.tail.trimEnd().split('\n').slice(-30)) out.push(`      ${line}`);
  }
  if (result.inRepo) out.push(`  ${'changes'.padEnd(10)} ${String(result.files).padEnd(5)} file(s), +${result.added} -${result.removed} against ${result.base}`);
  else out.push('  changes    none  not a git repository: the diff was not inspected');
  for (const f of result.findings) {
    const where = f.path ? `${f.path}${f.line ? `:${f.line}` : ''}: ` : '';
    out.push(`  ${f.level === 'fail' ? 'FAIL' : 'note'}  ${where}${f.message}`);
  }
  const notes = result.findings.filter((f) => f.level === 'warn').length;
  out.push(result.pass ? `PASS${notes ? ` with ${notes} note(s): address each one or say why it stands` : ''}` : 'FAIL');
  return `${out.join('\n')}\n`;
}
