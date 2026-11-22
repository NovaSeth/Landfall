'use strict';
// Functional: an idempotency key that was already used returns the existing job; invalid enqueue calls are rejected
// and add nothing (unknown type, payload over 64 KiB of UTF-8).
const test = require('node:test');
const assert = require('node:assert');
const { setup, idle, refuses, pickStats } = require('./_q.js');

test('a used key returns the existing job, before and after it ran', async () => {
  const payloads = [];
  const ctx = setup({ handlers: { charge: async (payload) => { payloads.push(payload); } } });
  const { queue } = ctx;
  try {
    const a = await queue.enqueue('charge', { order: 1, amount: 4900 }, { idempotencyKey: 'order-1' });
    const again = await queue.enqueue('charge', { order: 1, amount: 9999 }, { idempotencyKey: 'order-1' });
    const b = await queue.enqueue('charge', { order: 2, amount: 1200 }, { idempotencyKey: 'order-2' });
    assert.strictEqual(a.idempotencyKey, 'order-1');
    assert.strictEqual(again.id, a.id);
    assert.notStrictEqual(b.id, a.id);
    assert.strictEqual(queue.stats().total, 2);
    queue.start();
    await idle(queue);
    assert.deepStrictEqual(payloads, [{ order: 1, amount: 4900 }, { order: 2, amount: 1200 }]);
    const later = await queue.enqueue('charge', { order: 1, amount: 4900 }, { idempotencyKey: 'order-1' });
    assert.strictEqual(later.id, a.id);
    assert.strictEqual(later.status, 'completed');
    await idle(queue);
    assert.strictEqual(payloads.length, 2, 'the existing job must not run again');
    assert.deepStrictEqual(pickStats(queue.stats()), { pending: 0, running: 0, completed: 2, dead: 0, total: 2 });
    await queue.stop();
  } finally {
    ctx.cleanup();
  }
});

test('unknown types and oversized payloads are rejected and add nothing', async () => {
  const ctx = setup({ handlers: { 'send-email': async () => {} } });
  const { queue } = ctx;
  try {
    await refuses(() => queue.enqueue('send-sms', { to: '+48 600 000 000' }), 'an unknown job type was accepted');
    await refuses(() => queue.enqueue('send-email', { body: 'x'.repeat(66 * 1024) }), 'a payload over 64 KiB was accepted');
    await refuses(() => queue.enqueue('send-email', { body: 'ż'.repeat(33000) }), 'the limit counts UTF-8 bytes: 66 000 bytes were accepted');
    assert.strictEqual(queue.stats().total, 0);
    await queue.enqueue('send-email', { body: 'x'.repeat(60 * 1024) });
    await queue.enqueue('send-email', { body: 'ż'.repeat(30000) });
    assert.strictEqual(queue.stats().total, 2);
    await queue.stop();
  } finally {
    ctx.cleanup();
  }
});
