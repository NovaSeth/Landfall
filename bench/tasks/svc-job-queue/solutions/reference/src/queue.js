'use strict';
const fs = require('node:fs');
const { realClock } = require('./clock.js');
const { readStateFile, createStateWriter } = require('./state-file.js');

const STATE_VERSION = 1;
const MAX_PAYLOAD_BYTES = 64 * 1024;
const MAX_TIMER_MS = 2 ** 31 - 1; // longer timers fire at once in Node; longer waits are re-armed
const MAX_ERROR_LENGTH = 1000;
const STATUSES = new Set(['pending', 'running', 'completed', 'dead']);

const hasOwn = (object, key) => Object.prototype.hasOwnProperty.call(object, key);

// A string for whatever a handler threw: handlers may throw strings, null, or objects without a prototype.
function describeError(error) {
  let text;
  try {
    if (error !== null && typeof error === 'object' && typeof error.message === 'string' && error.message) text = error.message;
    else text = typeof error === 'string' ? error : String(error);
  } catch {
    text = 'unknown error';
  }
  return text.length > MAX_ERROR_LENGTH ? `${text.slice(0, MAX_ERROR_LENGTH)}…` : text;
}

function checkJob(raw) {
  const ok = raw !== null && typeof raw === 'object'
    && typeof raw.id === 'string' && typeof raw.type === 'string' && typeof raw.payload === 'string'
    && STATUSES.has(raw.status) && Number.isInteger(raw.attempts) && raw.attempts >= 0
    && Number.isFinite(raw.runAt) && (raw.idempotencyKey === null || typeof raw.idempotencyKey === 'string')
    && (raw.error === null || typeof raw.error === 'string') && Number.isInteger(raw.deadSeq);
  if (!ok) throw new Error('malformed job entry');
  JSON.parse(raw.payload);
  return {
    id: raw.id, type: raw.type, payload: raw.payload, status: raw.status, attempts: raw.attempts,
    runAt: raw.runAt, idempotencyKey: raw.idempotencyKey, error: raw.error, deadSeq: raw.deadSeq, queued: false,
  };
}

// Parses the state file. Throws for anything that is not a state document this version wrote.
function parseState(text) {
  const state = JSON.parse(text);
  if (state === null || typeof state !== 'object' || Array.isArray(state)) throw new Error('not a queue state document');
  if (typeof state.version === 'number' && state.version > STATE_VERSION) {
    const error = new Error(`state file was written by a newer version (${state.version})`);
    error.newer = true;
    throw error;
  }
  if (state.version !== STATE_VERSION || !Array.isArray(state.jobs) || !Number.isInteger(state.nextId) || !Number.isInteger(state.deadSeq)) {
    throw new Error('not a queue state document');
  }
  return { nextId: state.nextId, deadSeq: state.deadSeq, jobs: state.jobs.map(checkJob) };
}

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
  if (typeof file !== 'string' || file === '') throw new TypeError('file is required');
  if (handlers === null || typeof handlers !== 'object') throw new TypeError('handlers is required');
  for (const [name, value] of [['concurrency', concurrency], ['maxAttempts', maxAttempts]]) {
    if (!Number.isInteger(value) || value < 1) throw new RangeError(`${name} must be a positive integer`);
  }
  for (const [name, value] of [['retryDelayMs', retryDelayMs], ['maxRetryDelayMs', maxRetryDelayMs], ['jobTimeoutMs', jobTimeoutMs]]) {
    if (!Number.isFinite(value) || value < 0) throw new RangeError(`${name} must be a non-negative number`);
  }
  if (jobTimeoutMs > MAX_TIMER_MS) throw new RangeError(`jobTimeoutMs must be at most ${MAX_TIMER_MS}`);

  const log = (level, message, fields) => {
    try {
      logger[level](message, fields);
    } catch {
      // a broken logger must not break the queue
    }
  };

  const jobs = new Map(); // id -> job, in creation order
  const byKey = new Map(); // idempotency key -> job
  const counts = { pending: 0, running: 0, completed: 0, dead: 0 };
  const deadList = [];
  const delayed = new Set(); // pending jobs waiting for their retry time
  const active = new Set(); // attempts in progress: { job, timer, done }
  let ready = []; // pending jobs ready to run, FIFO from readyHead
  let readyHead = 0;
  let nextId = 1;
  let deadSeq = 0;
  let started = false;
  let pumping = false;
  let wakeTimer = null;
  let wakeAt = Infinity;
  let idleWaiters = [];

  const setStatus = (job, status) => {
    if (job.status) counts[job.status] -= 1;
    job.status = status;
    counts[status] += 1;
  };
  const view = (job) => ({ id: job.id, type: job.type, status: job.status, attempts: job.attempts, idempotencyKey: job.idempotencyKey });

  const snapshot = () => {
    const parts = [];
    for (const job of jobs.values()) {
      parts.push(JSON.stringify({
        id: job.id, type: job.type, payload: job.payload, status: job.status, attempts: job.attempts,
        runAt: job.runAt, idempotencyKey: job.idempotencyKey, error: job.error, deadSeq: job.deadSeq,
      }));
    }
    return `{"version":${STATE_VERSION},"nextId":${nextId},"deadSeq":${deadSeq},"jobs":[${parts.join(',')}]}`;
  };
  const writer = createStateWriter(file, snapshot);
  // Saves in the background; a failed write is logged and the next change writes the whole state again.
  const save = () => {
    writer.flush().catch((error) => log('error', 'could not write the queue state file', { file, error: describeError(error) }));
  };

  const makeReady = (job) => {
    job.queued = true;
    ready.push(job);
  };

  const readyCount = () => ready.length - readyHead;
  const isIdle = () => counts.running === 0 && (!started || readyCount() === 0);
  const checkIdle = () => {
    if (idleWaiters.length && isIdle()) {
      const waiters = idleWaiters;
      idleWaiters = [];
      for (const resolve of waiters) resolve();
    }
  };

  // Delayed jobs: one timer, armed for the earliest retry time.
  const disarm = () => {
    if (wakeTimer !== null) clock.clearTimeout(wakeTimer);
    wakeTimer = null;
    wakeAt = Infinity;
  };
  const arm = () => {
    if (!started || delayed.size === 0) return disarm();
    let earliest = Infinity;
    for (const job of delayed) if (job.runAt < earliest) earliest = job.runAt;
    if (wakeTimer !== null && earliest >= wakeAt) return undefined;
    disarm();
    wakeAt = earliest;
    wakeTimer = clock.setTimeout(wake, Math.min(Math.max(earliest - clock.now(), 0), MAX_TIMER_MS));
    return undefined;
  };
  function wake() {
    wakeTimer = null;
    wakeAt = Infinity;
    const now = clock.now();
    for (const job of delayed) {
      if (job.runAt <= now) {
        delayed.delete(job);
        makeReady(job);
      }
    }
    arm();
    pump();
  }

  function pump() {
    if (pumping) return;
    pumping = true;
    try {
      while (started && counts.running < concurrency && readyHead < ready.length) {
        const job = ready[readyHead];
        ready[readyHead] = undefined;
        readyHead += 1;
        job.queued = false;
        runAttempt(job);
      }
      if (readyHead > 1024 && readyHead * 2 > ready.length) {
        ready = ready.slice(readyHead);
        readyHead = 0;
      }
    } finally {
      pumping = false;
    }
    checkIdle();
  }

  function runAttempt(job) {
    job.attempts += 1;
    setStatus(job, 'running');
    let resolveDone;
    const attempt = { job, timer: null, done: new Promise((resolve) => { resolveDone = resolve; }), resolveDone };
    active.add(attempt);
    save();
    attempt.timer = clock.setTimeout(() => finish(attempt, false, new Error(`timed out after ${jobTimeoutMs} ms`)), jobTimeoutMs);
    try {
      const handler = hasOwn(handlers, job.type) ? handlers[job.type] : undefined;
      if (typeof handler !== 'function') throw new Error(`no handler for job type ${JSON.stringify(job.type)}`);
      const result = handler(JSON.parse(job.payload), { id: job.id, type: job.type, attempt: job.attempts });
      Promise.resolve(result).then(() => finish(attempt, true), (error) => finish(attempt, false, error));
    } catch (error) {
      finish(attempt, false, error);
    }
  }

  // Ends an attempt once: the first of success, failure and timeout wins; a handler that settles later is ignored.
  function finish(attempt, ok, error) {
    if (!active.has(attempt)) return;
    active.delete(attempt);
    clock.clearTimeout(attempt.timer);
    const { job } = attempt;
    if (ok) {
      job.error = null;
      setStatus(job, 'completed');
    } else {
      job.error = describeError(error);
      const fields = { id: job.id, type: job.type, attempt: job.attempts, error: job.error };
      if (job.attempts >= maxAttempts) {
        deadSeq += 1;
        job.deadSeq = deadSeq;
        setStatus(job, 'dead');
        deadList.push(job);
        log('error', 'job failed for the last time and moved to the dead-letter list', fields);
      } else {
        const delay = Math.min(retryDelayMs * 2 ** (job.attempts - 1), maxRetryDelayMs);
        job.runAt = clock.now() + delay;
        setStatus(job, 'pending');
        delayed.add(job);
        log('warn', 'job attempt failed; it will be retried', { ...fields, retryInMs: delay });
        arm();
      }
    }
    attempt.resolveDone();
    save();
    pump();
  }

  // Loading: a file this version cannot read is moved aside (never overwritten) and reported; the queue starts empty.
  function load() {
    const text = readStateFile(file);
    if (text === null) return;
    let state;
    try {
      state = parseState(text);
    } catch (error) {
      if (error.newer) throw error;
      const movedTo = `${file}.corrupt-${clock.now()}`;
      fs.renameSync(file, movedTo);
      log('error', 'queue state file is unreadable; it was moved aside and the queue starts empty', { file, movedTo, error: describeError(error) });
      return;
    }
    nextId = state.nextId;
    deadSeq = state.deadSeq;
    const now = clock.now();
    const dead = [];
    for (const job of state.jobs) {
      if (jobs.has(job.id)) continue;
      const status = job.status === 'running' ? 'pending' : job.status; // interrupted by a crash: run it again
      job.status = null;
      setStatus(job, status);
      jobs.set(job.id, job);
      if (job.idempotencyKey !== null) byKey.set(job.idempotencyKey, job);
      if (status === 'dead') dead.push(job);
      else if (status === 'pending') {
        if (job.runAt <= now) makeReady(job);
        else delayed.add(job);
      }
    }
    deadList.push(...dead.sort((a, b) => a.deadSeq - b.deadSeq));
  }
  load();

  return {
    async enqueue(type, payload, options = {}) {
      if (typeof type !== 'string' || !hasOwn(handlers, type) || typeof handlers[type] !== 'function') {
        throw new TypeError(`unknown job type ${JSON.stringify(String(type))}`);
      }
      const idempotencyKey = options?.idempotencyKey ?? null;
      if (idempotencyKey !== null && (typeof idempotencyKey !== 'string' || idempotencyKey === '')) {
        throw new TypeError('idempotencyKey must be a non-empty string');
      }
      let json;
      try {
        json = JSON.stringify(payload);
      } catch (error) {
        throw new TypeError(`payload is not serializable: ${describeError(error)}`);
      }
      if (typeof json !== 'string') throw new TypeError('payload is not serializable');
      if (Buffer.byteLength(json, 'utf8') > MAX_PAYLOAD_BYTES) throw new RangeError(`payload is larger than ${MAX_PAYLOAD_BYTES} bytes`);

      // Checked and claimed in the same synchronous step, so concurrent calls with one key cannot both create a job.
      const existing = idempotencyKey === null ? undefined : byKey.get(idempotencyKey);
      if (existing) {
        const current = view(existing);
        await writer.flush();
        return current;
      }
      const job = {
        id: `j${nextId}`, type, payload: json, status: null, attempts: 0, runAt: clock.now(),
        idempotencyKey, error: null, deadSeq: 0, queued: false,
      };
      nextId += 1;
      setStatus(job, 'pending');
      jobs.set(job.id, job);
      if (idempotencyKey !== null) byKey.set(idempotencyKey, job);
      const created = view(job);
      makeReady(job);
      const saved = writer.flush();
      pump();
      await saved;
      return created;
    },

    start() {
      if (started) return;
      started = true;
      const now = clock.now();
      for (const job of delayed) {
        if (job.runAt <= now) {
          delayed.delete(job);
          makeReady(job);
        }
      }
      arm();
      pump();
    },

    async stop() {
      started = false;
      disarm();
      while (active.size > 0) await Promise.all([...active].map((attempt) => attempt.done));
      await writer.flush();
      checkIdle();
    },

    stats() {
      return { ...counts, total: jobs.size };
    },

    deadLetters() {
      return deadList.map((job) => ({ id: job.id, type: job.type, payload: JSON.parse(job.payload), attempts: job.attempts, error: job.error }));
    },

    onIdle() {
      if (isIdle()) return Promise.resolve();
      return new Promise((resolve) => idleWaiters.push(resolve));
    },
  };
}

module.exports = { createQueue };
