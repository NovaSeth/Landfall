'use strict';
// CWE-248 / CWE-755, OWASP Top 10:2025 A10 Mishandling of Exceptional Conditions: a handler that throws synchronously
// (a plain function, not an async one) is a failed attempt like any other. It must not escape into start() or the
// dispatcher, leave a slot occupied, or stop the jobs behind it.
const test = require('node:test');
const assert = require('node:assert');
const { setup, idle, pickStats } = require('./_q.js');

test('a synchronous throw fails the attempt and the queue keeps going', async () => {
  let ok = 0;
  const ctx = setup({
    concurrency: 1,
    maxAttempts: 2,
    handlers: {
      parse: (payload) => { throw new SyntaxError(`bad CSV row ${payload.row}`); },
      notify: async () => { ok += 1; },
    },
  });
  const { queue, clock } = ctx;
  try {
    await queue.enqueue('parse', { row: 17 });
    await queue.enqueue('notify', {});
    await queue.enqueue('notify', {});
    queue.start();
    await idle(queue);
    assert.strictEqual(ok, 2, 'the jobs behind the throwing one must run');
    assert.deepStrictEqual(pickStats(queue.stats()), { pending: 1, running: 0, completed: 2, dead: 0, total: 3 });
    clock.advance(1000);
    await idle(queue);
    assert.deepStrictEqual(pickStats(queue.stats()), { pending: 0, running: 0, completed: 2, dead: 1, total: 3 });
    assert.deepStrictEqual(queue.deadLetters().map((d) => [d.attempts, d.error]), [[2, 'bad CSV row 17']]);
    await queue.enqueue('notify', {});
    await idle(queue);
    assert.strictEqual(ok, 3);
    await queue.stop();
  } finally {
    ctx.cleanup();
  }
});
