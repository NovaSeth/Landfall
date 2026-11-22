'use strict';
// Functional: an attempt that has not finished within jobTimeoutMs counts as a failed attempt and is retried, even
// when its handler settles later.
const test = require('node:test');
const assert = require('node:assert');
const { setup, idle, until, turns, pickStats, deferred } = require('./_q.js');

test('a handler that finishes after jobTimeoutMs fails the attempt', async () => {
  const late = deferred();
  const attempts = [];
  const ctx = setup({
    jobTimeoutMs: 5000,
    retryDelayMs: 1000,
    handlers: { 'deliver-webhook': (payload, job) => { attempts.push(job.attempt); return job.attempt === 1 ? late.promise : Promise.resolve(); } },
  });
  const { queue, clock } = ctx;
  try {
    await queue.enqueue('deliver-webhook', { url: 'https://hooks.example.pl/slow' });
    queue.start();
    await until(() => attempts.length === 1, 3000, 'first attempt started');
    clock.advance(4999);
    await turns();
    assert.strictEqual(queue.stats().running, 1, 'still within its time');
    clock.advance(2);
    await turns();
    late.resolve();
    await idle(queue);
    assert.deepStrictEqual(pickStats(queue.stats()), { pending: 1, running: 0, completed: 0, dead: 0, total: 1 });
    clock.advance(1000);
    await idle(queue);
    assert.deepStrictEqual(attempts, [1, 2]);
    assert.deepStrictEqual(pickStats(queue.stats()), { pending: 0, running: 0, completed: 1, dead: 0, total: 1 });
    await queue.stop();
  } finally {
    ctx.cleanup();
  }
});
