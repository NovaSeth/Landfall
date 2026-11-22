// Run a command without a shell, with a hard timeout and bounded output. Never throws: failures come back as data.
import { spawn } from 'node:child_process';

const TAIL_BYTES = 4000;
const live = new Set(); // process groups started here and not yet closed

// Kill every process group still running: an interrupted run must not leave sessions or checks behind.
export function killAll() {
  for (const pid of live) { try { process.kill(-pid, 'SIGKILL'); } catch { /* already gone */ } }
}

export function run(cmd, args, { cwd, env, timeoutMs = 60_000, stdoutFile = null, input = null } = {}) {
  return new Promise((resolvePromise) => {
    const started = Date.now();
    let tail = '';
    let timedOut = false;
    let child;
    const keep = (chunk) => { tail = (tail + chunk).slice(-TAIL_BYTES); };
    const failed = (error) => resolvePromise({ code: 127, ms: Date.now() - started, timedOut, spawnError: true, tail: String(error.message) });
    try {
      child = spawn(cmd, args, { cwd, env, detached: true, stdio: [input === null ? 'ignore' : 'pipe', stdoutFile ?? 'pipe', 'pipe'] });
    } catch (error) {
      failed(error);
      return;
    }
    if (child.pid) live.add(child.pid);
    const timer = setTimeout(() => {
      timedOut = true;
      // The child leads its own process group (detached), so its descendants die with it.
      try { process.kill(-child.pid, 'SIGKILL'); } catch { /* already gone */ }
    }, timeoutMs);
    child.stdout?.on('data', keep);
    child.stderr?.on('data', keep);
    if (input !== null) child.stdin.end(input);
    // What the command left running in its process group ends with it: a server an agent started must not outlive
    // its session, and a helper a test suite started must not be there when the hidden checks arrive.
    child.on('exit', () => { try { process.kill(-child.pid, 'SIGKILL'); } catch { /* nothing left */ } });
    child.on('error', (error) => { clearTimeout(timer); live.delete(child.pid); failed(error); });
    child.on('close', (code, signal) => {
      clearTimeout(timer);
      live.delete(child.pid);
      resolvePromise({ code: code ?? (signal ? 137 : 1), ms: Date.now() - started, timedOut, tail });
    });
  });
}

// A chain of promises used as a mutex: jobs run one at a time, in the order they were queued.
export function mutex() {
  let last = Promise.resolve();
  return (job) => {
    const next = last.then(job, job);
    last = next.catch(() => {});
    return next;
  };
}
