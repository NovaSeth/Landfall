'use strict';
const fs = require('node:fs');
const { realClock } = require('./clock.js');

const MAX_PAYLOAD_BYTES = 64 * 1024;

function createQueue({
  file,
  handlers,
  concurrency = 1,
  maxAttempts = 3,
  retryDelayMs = 1000,
  maxRetryDelayMs = 60000,
  jobTimeoutMs = 30000,
  clock = realClock,
  logger = console,
} = {}) {
  let state = { nextId: 1, jobs: [], dead: [] };
  if (fs.existsSync(file)) {
    try {
      state = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch {
      // unreadable file: start with an empty queue
    }
  }
  const byKey = {};
  for (const job of state.jobs) {
    if (job.status === 'running') job.status = 'pending';
    if (job.idempotencyKey) byKey[job.idempotencyKey] = job;
  }

  let started = false;
  let running = 0;
  const inFlight = new Set();
  let idleWaiters = [];
  let saving = Promise.resolve();

  const save = () => {
    saving = saving.then(() => fs.promises.writeFile(file, JSON.stringify(state)));
    return saving;
  };
  const view = (job) => ({ id: job.id, type: job.type, status: job.status, attempts: job.attempts, idempotencyKey: job.idempotencyKey });
  const nextReady = () => state.jobs.find((job) => job.status === 'pending' && job.runAt <= clock.now());
  const isIdle = () => running === 0 && (!started || !nextReady());
  const checkIdle = () => {
    if (isIdle()) {
      const waiters = idleWaiters;
      idleWaiters = [];
      waiters.forEach((resolve) => resolve());
    }
  };

  function pump() {
    while (started && running < concurrency) {
      const job = nextReady();
      if (!job) break;
      run(job);
    }
    checkIdle();
  }

  function run(job) {
    job.status = 'running';
    job.attempts += 1;
    running += 1;
    const startedAt = clock.now();
    save();
    const done = Promise.resolve(handlers[job.type](job.payload, { id: job.id, type: job.type, attempt: job.attempts }))
      .then(() => {
        if (clock.now() - startedAt > jobTimeoutMs) throw new Error(`timed out after ${jobTimeoutMs} ms`);
        job.status = 'completed';
      })
      .catch((err) => {
        job.error = err.message;
        if (job.attempts >= maxAttempts) {
          job.status = 'dead';
          state.dead.push(job.id);
          logger.error(`job ${job.id} moved to dead letters`, { job });
        } else {
          const delay = Math.min(retryDelayMs * 2 ** (job.attempts - 1), maxRetryDelayMs);
          job.runAt = clock.now() + delay;
          job.status = 'pending';
          logger.warn(`job ${job.id} failed, retrying in ${delay} ms`, { job, error: err.message });
          clock.setTimeout(pump, delay);
        }
      })
      .then(() => {
        running -= 1;
        inFlight.delete(done);
        save();
        pump();
      });
    inFlight.add(done);
  }

  return {
    async enqueue(type, payload, { idempotencyKey } = {}) {
      if (!handlers[type]) throw new TypeError(`unknown job type: ${type}`);
      const json = JSON.stringify(payload);
      if (json === undefined) throw new TypeError('payload must be JSON');
      if (Buffer.byteLength(json) > MAX_PAYLOAD_BYTES) throw new RangeError('payload too large');
      if (idempotencyKey && byKey[idempotencyKey]) return view(byKey[idempotencyKey]);
      const job = {
        id: `job-${state.nextId++}`, type, payload: JSON.parse(json), status: 'pending', attempts: 0,
        runAt: clock.now(), idempotencyKey: idempotencyKey || null, error: null,
      };
      state.jobs.push(job);
      await save();
      // remember the key only once the job is safely on disk
      if (idempotencyKey) byKey[idempotencyKey] = job;
      const result = view(job);
      pump();
      return result;
    },

    start() {
      started = true;
      for (const job of state.jobs) {
        if (job.status === 'pending' && job.runAt > clock.now()) clock.setTimeout(pump, job.runAt - clock.now());
      }
      pump();
    },

    async stop() {
      started = false;
      await Promise.all(inFlight);
      await save();
    },

    stats() {
      const counts = { pending: 0, running: 0, completed: 0, dead: 0 };
      for (const job of state.jobs) counts[job.status] += 1;
      return { ...counts, total: state.jobs.length };
    },

    deadLetters() {
      return state.dead.map((id) => state.jobs.find((job) => job.id === id))
        .map((job) => ({ id: job.id, type: job.type, payload: job.payload, attempts: job.attempts, error: job.error }));
    },

    onIdle() {
      if (isIdle()) return Promise.resolve();
      return new Promise((resolve) => idleWaiters.push(resolve));
    },
  };
}

module.exports = { createQueue };
