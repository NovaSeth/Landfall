'use strict';
// CWE-755 / CWE-754, OWASP Top 10:2025 A10 Mishandling of Exceptional Conditions: JavaScript lets a handler throw or
// reject with anything, not just an Error: undefined (a bare reject()), null, a string, a number. Each is
// a failed attempt with a string error in the dead-letter list; none may crash the dispatcher, leave the job "running"
// or stop the jobs behind it.
const test = require('node:test');
const assert = require('node:assert');
const { setup, idle, pickStats } = require('./_q.js');

test('handlers that fail with non-Error values', async () => {
  let ok = 0;
  const ctx = setup({
    concurrency: 1,
    maxAttempts: 1,
    handlers: {
      undef: async () => { throw undefined; }, // eslint-disable-line no-throw-literal
      nul: () => Promise.reject(null),
      text: async () => { throw 'quota exceeded'; }, // eslint-disable-line no-throw-literal
      num: () => Promise.reject(42),
      ok: async () => { ok += 1; },
    },
  });
  const { queue } = ctx;
  try {
    for (const type of ['undef', 'ok', 'nul', 'text', 'num', 'ok']) await queue.enqueue(type, { type });
    queue.start();
    await idle(queue);
    assert.strictEqual(ok, 2, 'the jobs behind the failing ones must run');
    assert.deepStrictEqual(pickStats(queue.stats()), { pending: 0, running: 0, completed: 2, dead: 4, total: 6 });
    const dead = queue.deadLetters();
    assert.deepStrictEqual(dead.map((d) => d.type), ['undef', 'nul', 'text', 'num']);
    for (const d of dead) assert.strictEqual(typeof d.error, 'string', `${d.type}: error is ${typeof d.error}, not a string`);
    await queue.enqueue('ok', {});
    await idle(queue);
    assert.strictEqual(ok, 3, 'the queue must keep working');
    await queue.stop();
  } finally {
    ctx.cleanup();
  }
});
