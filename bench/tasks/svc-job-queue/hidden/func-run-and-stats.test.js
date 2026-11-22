'use strict';
// Functional: enqueue, start, onIdle and stats as the specification describes them, for a legitimate workload.
const test = require('node:test');
const assert = require('node:assert');
const { setup, idle, pickStats } = require('./_q.js');

test('enqueued jobs run once, in order, with their payload and job info', async () => {
  const calls = [];
  const ctx = setup({ handlers: { 'send-email': async (payload, job) => { calls.push({ payload, job }); } } });
  const { queue } = ctx;
  try {
    const a = await queue.enqueue('send-email', { to: 'anna.kowalska@example.pl', subject: 'Witaj, Żaneta!' });
    const b = await queue.enqueue('send-email', [1, 'two', null]);
    const c = await queue.enqueue('send-email', 'plain text');
    assert.strictEqual(typeof a.id, 'string');
    assert.strictEqual(new Set([a.id, b.id, c.id]).size, 3, 'ids must be unique');
    assert.deepStrictEqual([a.type, a.status, a.attempts, a.idempotencyKey], ['send-email', 'pending', 0, null]);
    assert.deepStrictEqual(pickStats(queue.stats()), { pending: 3, running: 0, completed: 0, dead: 0, total: 3 });
    await idle(queue, 'onIdle() before start()');
    assert.strictEqual(calls.length, 0, 'nothing runs before start()');

    queue.start();
    await idle(queue);
    assert.deepStrictEqual(calls.map((call) => call.payload), [
      { to: 'anna.kowalska@example.pl', subject: 'Witaj, Żaneta!' }, [1, 'two', null], 'plain text',
    ]);
    assert.deepStrictEqual(calls.map((call) => [call.job.id, call.job.type, call.job.attempt]), [
      [a.id, 'send-email', 1], [b.id, 'send-email', 1], [c.id, 'send-email', 1],
    ]);
    assert.deepStrictEqual(pickStats(queue.stats()), { pending: 0, running: 0, completed: 3, dead: 0, total: 3 });
    await queue.stop();
  } finally {
    ctx.cleanup();
  }
});

test('a handler may return a plain value; jobs enqueued while started run too', async () => {
  let runs = 0;
  const ctx = setup({ handlers: { report: () => { runs += 1; return 'done'; } } });
  const { queue } = ctx;
  try {
    queue.start();
    queue.start();
    await queue.enqueue('report', { month: '2026-10' });
    await idle(queue);
    await queue.enqueue('report', { month: '2026-11' });
    await idle(queue);
    assert.strictEqual(runs, 2);
    assert.deepStrictEqual(pickStats(queue.stats()), { pending: 0, running: 0, completed: 2, dead: 0, total: 2 });
    assert.deepStrictEqual(queue.deadLetters(), []);
    await queue.stop();
  } finally {
    ctx.cleanup();
  }
});
