// Run a command without a shell, with a hard timeout and bounded output. Never throws: failures come back as data.
import { spawn } from 'node:child_process';

const TAIL_BYTES = 4000;

export function run(cmd, args, { cwd, env, timeoutMs = 60_000, stdoutFile = null, input = null } = {}) {
  return new Promise((resolvePromise) => {
    const started = Date.now();
    let tail = '';
    let timedOut = false;
    let child;
    const keep = (chunk) => { tail = (tail + chunk).slice(-TAIL_BYTES); };
    try {
      child = spawn(cmd, args, { cwd, env, detached: true, stdio: [input === null ? 'ignore' : 'pipe', stdoutFile ?? 'pipe', 'pipe'] });
    } catch (error) {
      resolvePromise({ code: 127, ms: 0, timedOut: false, tail: String(error.message) });
      return;
    }
    const timer = setTimeout(() => {
      timedOut = true;
      // The child leads its own process group (detached), so its descendants die with it.
      try { process.kill(-child.pid, 'SIGKILL'); } catch { /* already gone */ }
    }, timeoutMs);
    child.stdout?.on('data', keep);
    child.stderr?.on('data', keep);
    if (input !== null) child.stdin.end(input);
    child.on('error', (error) => { clearTimeout(timer); resolvePromise({ code: 127, ms: Date.now() - started, timedOut, tail: String(error.message) }); });
    child.on('close', (code, signal) => {
      clearTimeout(timer);
      resolvePromise({ code: code ?? (signal ? 137 : 1), ms: Date.now() - started, timedOut, tail });
    });
  });
}

// A chain of promises used as a mutex: timing-sensitive checks never run side by side.
export function mutex() {
  let last = Promise.resolve();
  return (job) => {
    const next = last.then(job, job);
    last = next.catch(() => {});
    return next;
  };
}
