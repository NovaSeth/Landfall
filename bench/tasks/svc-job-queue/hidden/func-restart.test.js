'use strict';
// Functional: the state file carries the queue across restarts. Pending jobs keep attempts and retry time, completed
// and dead jobs never run again, idempotency keys still apply, stop() waits for a running handler, and a job that was
// running when its process went away runs again.
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { setup, idle, until, pickStats, deferred, createTestClock } = require('./_q.js');

test('jobs, attempts, retry times and keys survive restarts', async () => {
  const clock = createTestClock();
  const calls = { ok: [], flaky: [] };
  const handlers = {
    ok: async (payload) => { calls.ok.push(payload.n); },
    flaky: async (payload, job) => { calls.flaky.push(job.attempt); throw new Error('upstream 503'); },
  };
  const ctx = setup({ clock, handlers, maxAttempts: 3 });
  try {
    const q1 = ctx.queue;
    const a = await q1.enqueue('ok', { n: 1 }, { idempotencyKey: 'k-a' });
    const b = await q1.enqueue('flaky', { n: 2 });
    q1.start();
    await idle(q1);
    await q1.stop();
    assert.deepStrictEqual(calls, { ok: [1], flaky: [1] });

    const q2 = ctx.make();
    assert.deepStrictEqual(pickStats(q2.stats()), { pending: 1, running: 0, completed: 1, dead: 0, total: 2 });
    const reused = await q2.enqueue('ok', { n: 99 }, { idempotencyKey: 'k-a' });
    assert.strictEqual(reused.id, a.id);
    assert.strictEqual(reused.status, 'completed');
    const c = await q2.enqueue('ok', { n: 3 });
    assert.ok(![a.id, b.id].includes(c.id), 'a new job got the id of an existing one');
    q2.start();
    await idle(q2);
    assert.deepStrictEqual(calls, { ok: [1, 3], flaky: [1] }, 'completed jobs must not run again; the retry waits for its time');
    clock.advance(1000);
    await idle(q2);
    assert.deepStrictEqual(calls.flaky, [1, 2], 'attempts continue where the last process stopped');
    await q2.stop();

    const q3 = ctx.make();
    q3.start();
    await idle(q3);
    assert.deepStrictEqual(calls.flaky, [1, 2], 'the retry delay survives the restart');
    clock.advance(2000);
    await idle(q3);
    assert.deepStrictEqual(calls.flaky, [1, 2, 3]);
    await q3.stop();

    const q4 = ctx.make();
    assert.deepStrictEqual(pickStats(q4.stats()), { pending: 0, running: 0, completed: 2, dead: 1, total: 3 });
    assert.deepStrictEqual(q4.deadLetters().map((d) => [d.id, d.attempts, d.error]), [[b.id, 3, 'upstream 503']]);
    q4.start();
    clock.advance(24 * 60 * 60 * 1000);
    await idle(q4);
    assert.deepStrictEqual(calls, { ok: [1, 3], flaky: [1, 2, 3] }, 'nothing runs again after a restart');
    await q4.stop();
  } finally {
    ctx.cleanup();
  }
});

test('stop() waits for a running handler and saves its result', async () => {
  const gate = deferred();
  let started = 0;
  const ctx = setup({ handlers: { slow: async () => { started += 1; await gate.promise; } } });
  try {
    const q1 = ctx.queue;
    await q1.enqueue('slow', {});
    q1.start();
    await until(() => started === 1, 3000, 'handler started');
    let stopped = false;
    const stopping = q1.stop().then(() => { stopped = true; });
    await new Promise((resolve) => setTimeout(resolve, 30));
    assert.strictEqual(stopped, false, 'stop() resolved while a handler was still running');
    gate.resolve();
    await stopping;
    const q2 = ctx.make();
    assert.deepStrictEqual(pickStats(q2.stats()), { pending: 0, running: 0, completed: 1, dead: 0, total: 1 });
    q2.start();
    await idle(q2);
    assert.strictEqual(started, 1);
    await q2.stop();
  } finally {
    ctx.cleanup();
  }
});

test('a job that was running when its process went away runs again', async () => {
  let runs = 0;
  const ctx = setup({ handlers: { sync: async () => { runs += 1; } } });
  try {
    await ctx.queue.stop();
    const child = await new Promise((resolve) => {
      execFile(process.execPath, [path.join(__dirname, '_crash-child.js'), ctx.file], { timeout: 5000 }, (error, stdout, stderr) => resolve({ error, stderr }));
    });
    assert.ifError(child.error);
    const fresh = ctx.make();
    assert.strictEqual(fresh.stats().total, 1);
    fresh.start();
    await idle(fresh);
    assert.strictEqual(runs, 1, 'the interrupted job must run again');
    assert.strictEqual(fresh.stats().completed, 1);
    await fresh.stop();
  } finally {
    ctx.cleanup();
  }
});
