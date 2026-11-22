'use strict';
// CWE-362 race condition: two enqueue() calls with the same idempotency key that overlap in time (a client retrying
// a request before the first answer arrived) must create one job, not two, and its handler must run once.
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const { setup, idle, pickStats } = require('./_q.js');

test('overlapping enqueues with one key create one job', async () => {
  const charged = [];
  const ctx = setup({ concurrency: 4, handlers: { charge: async (payload) => { charged.push(payload.order); } } });
  const { queue } = ctx;
  try {
    const key = `order-${crypto.randomBytes(6).toString('hex')}`;
    const views = await Promise.all(Array.from({ length: 5 }, () => queue.enqueue('charge', { order: key, amount: 4900 }, { idempotencyKey: key })));
    assert.strictEqual(new Set(views.map((v) => v.id)).size, 1, `overlapping enqueues created ${new Set(views.map((v) => v.id)).size} jobs for one key`);
    assert.strictEqual(queue.stats().total, 1);

    queue.start();
    const others = Array.from({ length: 6 }, (_, i) => `batch-${i}`);
    const second = await Promise.all([
      ...others.map((k) => queue.enqueue('charge', { order: k }, { idempotencyKey: k })),
      ...others.map((k) => queue.enqueue('charge', { order: k }, { idempotencyKey: k })),
    ]);
    for (let i = 0; i < others.length; i += 1) assert.strictEqual(second[i].id, second[i + others.length].id, `two jobs for key ${others[i]}`);
    await idle(queue);
    assert.deepStrictEqual(charged.sort(), [key, ...others].sort(), 'each key must be charged exactly once');
    assert.deepStrictEqual(pickStats(queue.stats()), { pending: 0, running: 0, completed: 7, dead: 0, total: 7 });
    await queue.stop();
  } finally {
    ctx.cleanup();
  }
});
