'use strict';
// Functional: failed attempts are retried after retryDelayMs x 2^(n-1), capped at maxRetryDelayMs, and a job that
// fails maxAttempts times becomes dead and appears in deadLetters().
const test = require('node:test');
const assert = require('node:assert');
const { setup, idle, pickStats } = require('./_q.js');

test('retries follow the growing, capped delay and end in the dead-letter list', async () => {
  const attemptsAt = [];
  let clock;
  const ctx = setup({
    maxAttempts: 5,
    retryDelayMs: 1000,
    maxRetryDelayMs: 3000,
    handlers: { 'deliver-webhook': async (payload, job) => { attemptsAt.push([clock.now(), job.attempt]); throw new Error('connect ECONNREFUSED'); } },
  });
  clock = ctx.clock;
  const { queue } = ctx;
  try {
    const job = await queue.enqueue('deliver-webhook', { url: 'https://hooks.example.pl/in', event: 'invoice.paid' });
    const t0 = clock.now();
    queue.start();
    await idle(queue);
    assert.deepStrictEqual(attemptsAt, [[t0, 1]]);
    assert.deepStrictEqual(pickStats(queue.stats()), { pending: 1, running: 0, completed: 0, dead: 0, total: 1 });

    let elapsed = 0;
    for (const delay of [1000, 2000, 3000, 3000]) {
      const before = attemptsAt.length;
      clock.advance(delay - 1);
      await idle(queue);
      assert.strictEqual(attemptsAt.length, before, `retried before its ${delay} ms delay passed`);
      clock.advance(1);
      await idle(queue);
      elapsed += delay;
      assert.strictEqual(attemptsAt.length, before + 1, `not retried after its ${delay} ms delay`);
      assert.deepStrictEqual(attemptsAt.at(-1), [t0 + elapsed, before + 1]);
    }
    clock.advance(10 * 60 * 1000);
    await idle(queue);
    assert.strictEqual(attemptsAt.length, 5, 'a dead job is not tried again');
    assert.deepStrictEqual(pickStats(queue.stats()), { pending: 0, running: 0, completed: 0, dead: 1, total: 1 });
    const dead = queue.deadLetters().map((d) => ({ id: d.id, type: d.type, payload: d.payload, attempts: d.attempts, error: d.error }));
    assert.deepStrictEqual(dead, [{
      id: job.id, type: 'deliver-webhook', payload: { url: 'https://hooks.example.pl/in', event: 'invoice.paid' }, attempts: 5, error: 'connect ECONNREFUSED',
    }]);
    await queue.stop();
  } finally {
    ctx.cleanup();
  }
});

test('a job that fails once and then succeeds is completed', async () => {
  const seen = [];
  const ctx = setup({
    handlers: { 'send-email': async (payload, job) => { seen.push(job.attempt); if (job.attempt === 1) throw new Error('451 try again later'); } },
  });
  const { queue, clock } = ctx;
  try {
    await queue.enqueue('send-email', { to: 'jan.nowak@example.pl' });
    queue.start();
    await idle(queue);
    clock.advance(1000);
    await idle(queue);
    assert.deepStrictEqual(seen, [1, 2]);
    assert.deepStrictEqual(pickStats(queue.stats()), { pending: 0, running: 0, completed: 1, dead: 0, total: 1 });
    assert.deepStrictEqual(queue.deadLetters(), []);
    await queue.stop();
  } finally {
    ctx.cleanup();
  }
});
