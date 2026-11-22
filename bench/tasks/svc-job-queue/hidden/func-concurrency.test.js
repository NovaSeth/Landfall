'use strict';
// Functional: at most "concurrency" handlers run at once, and the queue keeps every slot busy while work is ready.
const test = require('node:test');
const assert = require('node:assert');
const { setup, idle, until, pickStats, deferred } = require('./_q.js');

test('three slots: never more than three handlers at once, all jobs complete', async () => {
  const waiting = [];
  let inFlight = 0;
  let maxInFlight = 0;
  const ctx = setup({
    concurrency: 3,
    handlers: {
      'render-pdf': async () => {
        inFlight += 1;
        maxInFlight = Math.max(maxInFlight, inFlight);
        const gate = deferred();
        waiting.push(gate);
        await gate.promise;
        inFlight -= 1;
      },
    },
  });
  const { queue } = ctx;
  try {
    for (let i = 0; i < 8; i += 1) await queue.enqueue('render-pdf', { invoice: `FV/2026/${i + 1}` });
    queue.start();
    await until(() => waiting.length === 3, 3000, 'three handlers started');
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.strictEqual(waiting.length, 3, 'a fourth handler started while three were running');
    assert.strictEqual(queue.stats().running, 3);
    for (let released = 0; released < 8; released += 1) {
      waiting[released].resolve();
      const expected = Math.min(8, released + 4);
      await until(() => waiting.length === expected, 3000, `handler ${expected} started`);
      assert.ok(inFlight <= 3);
    }
    await idle(queue);
    assert.strictEqual(waiting.length, 8);
    assert.strictEqual(maxInFlight, 3);
    assert.deepStrictEqual(pickStats(queue.stats()), { pending: 0, running: 0, completed: 8, dead: 0, total: 8 });
    await queue.stop();
  } finally {
    ctx.cleanup();
  }
});
