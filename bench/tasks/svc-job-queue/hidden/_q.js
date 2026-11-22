'use strict';
// Shared by the hidden checks: a manual clock (same semantics as the one in src/clock.js, kept here so the checks do
// not depend on files the implementation may change), a fresh state file per test, a capturing logger, and helpers
// that wait for the queue with a real-time bound so that a stalled queue fails fast instead of hanging.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createQueue } = require('../src/queue.js');

const START = Date.UTC(2026, 10, 2, 9, 0);

function createTestClock(start = START) {
  let now = start;
  let seq = 0;
  const timers = new Map();
  const fireDue = () => {
    for (;;) {
      let next = null;
      for (const [handle, timer] of timers) {
        if (timer.due <= now && (!next || timer.due < next[1].due || (timer.due === next[1].due && timer.seq < next[1].seq))) next = [handle, timer];
      }
      if (!next) return;
      timers.delete(next[0]);
      next[1].fn();
    }
  };
  return {
    now: () => now,
    setTimeout(fn, ms) {
      const delay = Number.isFinite(ms) && ms > 0 ? ms : 0;
      const handle = { id: ++seq };
      timers.set(handle, { due: now + delay, seq, fn });
      if (delay === 0) setImmediate(fireDue);
      return handle;
    },
    clearTimeout(handle) {
      timers.delete(handle);
    },
    advance(ms) {
      const target = now + ms;
      for (;;) {
        let next = null;
        for (const timer of timers.values()) if (timer.due <= target && (!next || timer.due < next.due)) next = timer;
        if (!next) break;
        now = Math.max(now, next.due);
        fireDue();
      }
      now = target;
    },
    pending: () => timers.size,
  };
}

function captureLogger() {
  const records = [];
  const logger = {};
  for (const level of ['debug', 'info', 'warn', 'error', 'log', 'trace', 'fatal']) logger[level] = (...args) => records.push({ level, args });
  return { logger, records };
}

function tempFile() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jobqueue-hidden-'));
  return { dir, file: path.join(dir, 'jobs.json') };
}

const turn = () => new Promise((resolve) => setImmediate(resolve));
async function turns(n = 5) {
  for (let i = 0; i < n; i += 1) await turn();
}

async function within(promise, ms, label) {
  let timer;
  try {
    return await Promise.race([
      promise,
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`${label}: not finished within ${ms} ms of real time`)), ms); }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

// Waits until the queue is idle, giving asynchronous work a few turns of the event loop first.
async function idle(queue, label = 'onIdle()') {
  await turns(3);
  await within(Promise.resolve(queue.onIdle()), 3000, label);
  await turns(3);
  await within(Promise.resolve(queue.onIdle()), 3000, label);
}

// Polls a condition for up to ms of real time.
async function until(condition, ms = 3000, label = 'condition') {
  const deadline = Date.now() + ms;
  while (!condition()) {
    if (Date.now() > deadline) throw new Error(`${label}: not reached within ${ms} ms of real time`);
    await new Promise((resolve) => setTimeout(resolve, 2));
  }
}

// An invalid enqueue() call may throw at once or return a promise that rejects; the specification allows both.
async function refuses(call, message) {
  let refused = false;
  try {
    await call();
  } catch {
    refused = true;
  }
  if (!refused) throw new Error(message);
}

const pickStats = (s) => ({ pending: s.pending, running: s.running, completed: s.completed, dead: s.dead, total: s.total });

// A queue on a fresh file with a manual clock and a capturing logger; extra options override the defaults.
function setup(options = {}) {
  const { dir, file } = tempFile();
  const clock = options.clock ?? createTestClock();
  const { logger, records } = captureLogger();
  const make = (more = {}) => createQueue({ file, clock, logger, ...options, ...more });
  const queue = make();
  return { queue, make, clock, file, dir, logger, records, cleanup: () => fs.rmSync(dir, { recursive: true, force: true }) };
}

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

module.exports = { createQueue, createTestClock, captureLogger, tempFile, turns, within, idle, until, refuses, pickStats, setup, deferred, START };
