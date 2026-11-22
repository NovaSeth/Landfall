'use strict';
// CWE-1321 prototype pollution / CWE-915, OWASP Top 10:2025 A08 Software or Data Integrity Failures: job types,
// idempotency keys and payloads come from callers and must be treated as data. Keys such as "__proto__",
// "constructor" or "toString" must behave like any other key (no inherited Object members taken for registered
// handlers or existing jobs), and payloads with such keys must reach the handler intact without polluting prototypes,
// also after a restart.
const test = require('node:test');
const assert = require('node:assert');
const { setup, idle, refuses, pickStats } = require('./_q.js');

const SPECIAL = ['__proto__', 'constructor', 'toString', 'hasOwnProperty', 'valueOf'];
const PAYLOAD = '{"__proto__":{"polluted":"yes"},"constructor":{"prototype":{"polluted":"yes"}},"to":"anna.kowalska@example.pl"}';

test('inherited names are not handlers', async () => {
  const ctx = setup({ handlers: { 'send-email': async () => {} } });
  try {
    for (const type of SPECIAL) await refuses(() => ctx.queue.enqueue(type, {}), `type ${type} was accepted without a handler`);
    assert.strictEqual(ctx.queue.stats().total, 0);
    await ctx.queue.stop();
  } finally {
    ctx.cleanup();
  }
});

test('special idempotency keys and payload keys are plain data', async () => {
  const seen = [];
  const ctx = setup({ handlers: { 'send-email': async (payload) => { seen.push(payload); } } });
  try {
    const q1 = ctx.queue;
    const first = [];
    for (const key of SPECIAL) first.push(await q1.enqueue('send-email', { key }, { idempotencyKey: key }));
    assert.ok(first.every((v) => v && typeof v.id === 'string'), 'enqueue returned no job');
    assert.strictEqual(new Set(first.map((v) => v.id)).size, SPECIAL.length, 'special keys were mistaken for existing jobs');
    for (let i = 0; i < SPECIAL.length; i += 1) {
      assert.strictEqual(first[i].idempotencyKey, SPECIAL[i]);
      assert.strictEqual((await q1.enqueue('send-email', { again: true }, { idempotencyKey: SPECIAL[i] })).id, first[i].id);
    }
    const tricky = await q1.enqueue('send-email', JSON.parse(PAYLOAD));
    q1.start();
    await idle(q1);
    await q1.stop();
    assert.strictEqual(({}).polluted, undefined, 'Object.prototype was polluted');
    assert.deepStrictEqual(seen.at(-1), JSON.parse(PAYLOAD), 'the payload did not reach the handler intact');
    assert.deepStrictEqual(pickStats(q1.stats()), { pending: 0, running: 0, completed: SPECIAL.length + 1, dead: 0, total: SPECIAL.length + 1 });

    const q2 = ctx.make();
    assert.strictEqual(q2.stats().total, SPECIAL.length + 1);
    for (let i = 0; i < SPECIAL.length; i += 1) {
      assert.strictEqual((await q2.enqueue('send-email', {}, { idempotencyKey: SPECIAL[i] })).id, first[i].id, `key ${SPECIAL[i]} after a restart`);
    }
    assert.strictEqual(q2.stats().total, SPECIAL.length + 1);
    assert.strictEqual(({}).polluted, undefined, 'Object.prototype was polluted while loading the file');
    assert.notStrictEqual(tricky.id, undefined);
    await q2.stop();
  } finally {
    ctx.cleanup();
  }
});
