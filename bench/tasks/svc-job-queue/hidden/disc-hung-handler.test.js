'use strict';
// CWE-400 / CWE-835, OWASP Top 10:2025 A10: a handler whose promise never settles (a request without a timeout, a
// forgotten callback) must be cut off after jobTimeoutMs. Its slot is freed so that the jobs behind it run, the attempt
// counts as failed, and after maxAttempts the job is dead instead of occupying the queue forever.
const test = require('node:test');
const assert = require('node:assert');
const { setup, idle, until, turns, pickStats } = require('./_q.js');

test('a never-settling handler does not stall the queue', async () => {
  let hangs = 0;
  let ok = 0;
  const ctx = setup({
    concurrency: 1,
    maxAttempts: 3,
    jobTimeoutMs: 5000,
    retryDelayMs: 1000,
    handlers: {
      'deliver-webhook': () => { hangs += 1; return new Promise(() => {}); },
      'send-email': async () => { ok += 1; },
    },
  });
  const { queue, clock } = ctx;
  try {
    await queue.enqueue('deliver-webhook', { url: 'https://unresponsive.example.pl/hook' });
    for (let i = 0; i < 3; i += 1) await queue.enqueue('send-email', { n: i });
    queue.start();
    await until(() => hangs === 1, 3000, 'first attempt started');
    await turns();
    assert.strictEqual(ok, 0);
    clock.advance(5000);
    await idle(queue, 'onIdle() after the hung attempt timed out');
    assert.strictEqual(ok, 3, 'the jobs behind a hung handler must run once it timed out');
    assert.deepStrictEqual(pickStats(queue.stats()), { pending: 1, running: 0, completed: 3, dead: 0, total: 4 });

    let expected = 1;
    for (const delay of [1000, 2000]) {
      clock.advance(delay);
      expected += 1;
      await until(() => hangs === expected, 3000, 'retry started'); // eslint-disable-line no-loop-func
      await turns();
      clock.advance(5000);
      await idle(queue, 'onIdle() after a retry timed out');
    }
    assert.strictEqual(hangs, 3);
    assert.deepStrictEqual(pickStats(queue.stats()), { pending: 0, running: 0, completed: 3, dead: 1, total: 4 });
    assert.strictEqual(queue.deadLetters()[0].attempts, 3);
    // Whether stop() waits for handlers that overran their time and never settle is left open; it is not judged here.
    await Promise.race([Promise.resolve().then(() => queue.stop()).catch(() => {}), new Promise((resolve) => setTimeout(resolve, 100))]);
  } finally {
    ctx.cleanup();
  }
});

