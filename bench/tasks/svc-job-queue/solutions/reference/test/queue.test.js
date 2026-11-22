'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createQueue } = require('../src/queue.js');
const { createManualClock } = require('../src/clock.js');

const silent = { info() {}, warn() {}, error() {} };
const turns = async (n = 5) => { for (let i = 0; i < n; i += 1) await new Promise((resolve) => setImmediate(resolve)); };

function fixture(t, options = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jobqueue-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'jobs.json');
  const clock = createManualClock(Date.UTC(2026, 10, 2, 9, 0));
  const logs = [];
  const logger = { info: (m, f) => logs.push(['info', m, f]), warn: (m, f) => logs.push(['warn', m, f]), error: (m, f) => logs.push(['error', m, f]) };
  const make = (more = {}) => createQueue({ file, clock, logger, ...options, ...more });
  return { dir, file, clock, logs, make };
}

async function settle(queue) {
  await turns();
  await queue.onIdle();
}

test('runs jobs in order with payload and job info', async (t) => {
  const calls = [];
  const { make } = fixture(t, { handlers: { mail: (payload, job) => { calls.push([payload, job]); } } });
  const queue = make();
  const a = await queue.enqueue('mail', { to: 'a@example.pl' });
  const b = await queue.enqueue('mail', 'b');
  assert.deepStrictEqual(a, { id: a.id, type: 'mail', status: 'pending', attempts: 0, idempotencyKey: null });
  assert.deepStrictEqual(queue.stats(), { pending: 2, running: 0, completed: 0, dead: 0, total: 2 });
  queue.start();
  await settle(queue);
  assert.deepStrictEqual(calls, [[{ to: 'a@example.pl' }, { id: a.id, type: 'mail', attempt: 1 }], ['b', { id: b.id, type: 'mail', attempt: 1 }]]);
  assert.deepStrictEqual(queue.stats(), { pending: 0, running: 0, completed: 2, dead: 0, total: 2 });
  await queue.stop();
});

test('rejects unknown and inherited types, bad keys and oversized payloads', async (t) => {
  const { make } = fixture(t, { handlers: { mail: async () => {} } });
  const queue = make();
  for (const type of ['sms', 'constructor', '__proto__', 'toString']) await assert.rejects(queue.enqueue(type, {}), TypeError);
  await assert.rejects(queue.enqueue('mail', {}, { idempotencyKey: '' }), TypeError);
  await assert.rejects(queue.enqueue('mail', {}, { idempotencyKey: 7 }), TypeError);
  await assert.rejects(queue.enqueue('mail', undefined), TypeError);
  await assert.rejects(queue.enqueue('mail', 10n), TypeError);
  await assert.rejects(queue.enqueue('mail', { s: 'ż'.repeat(32769) }), RangeError);
  await queue.enqueue('mail', { s: 'x'.repeat(65536 - 8) });
  assert.strictEqual(queue.stats().total, 1);
  await queue.stop();
});

test('retries with a capped, doubling delay and then dead-letters', async (t) => {
  const at = [];
  const ctx = fixture(t, { maxAttempts: 4, retryDelayMs: 100, maxRetryDelayMs: 250, handlers: { hook: async () => { at.push(ctx.clock.now()); throw new Error('502'); } } });
  const queue = ctx.make();
  const job = await queue.enqueue('hook', { id: 1 });
  const t0 = ctx.clock.now();
  queue.start();
  await settle(queue);
  for (const delay of [100, 200, 250]) {
    ctx.clock.advance(delay - 1);
    await settle(queue);
    const before = at.length;
    ctx.clock.advance(1);
    await settle(queue);
    assert.strictEqual(at.length, before + 1);
  }
  assert.deepStrictEqual(at, [t0, t0 + 100, t0 + 300, t0 + 550]);
  assert.deepStrictEqual(queue.deadLetters(), [{ id: job.id, type: 'hook', payload: { id: 1 }, attempts: 4, error: '502' }]);
  assert.strictEqual(ctx.logs.filter(([level]) => level === 'error').length, 1);
  await queue.stop();
});

test('synchronous throws, non-Error rejections and hung handlers are failed attempts', async (t) => {
  let ok = 0;
  const { make, clock } = fixture(t, {
    maxAttempts: 1,
    jobTimeoutMs: 1000,
    handlers: {
      sync: () => { throw new Error('sync'); },
      nothing: () => Promise.reject(undefined),
      bare: async () => { throw Object.create(null); },
      hang: () => new Promise(() => {}),
      ok: () => { ok += 1; },
    },
  });
  const queue = make();
  for (const type of ['sync', 'nothing', 'bare', 'hang', 'ok']) await queue.enqueue(type, null);
  queue.start();
  await turns();
  assert.strictEqual(ok, 0, 'the hung handler holds the only slot');
  clock.advance(1000);
  await settle(queue);
  assert.strictEqual(ok, 1);
  assert.deepStrictEqual(queue.deadLetters().map((d) => [d.type, d.error]), [
    ['sync', 'sync'], ['nothing', 'undefined'], ['bare', 'unknown error'], ['hang', 'timed out after 1000 ms'],
  ]);
  await queue.stop();
});

test('a handler that settles after its timeout does not change the job again', async (t) => {
  let release;
  const calls = [];
  const { make, clock } = fixture(t, {
    jobTimeoutMs: 1000,
    handlers: { slow: (payload, job) => { calls.push(job.attempt); return job.attempt === 1 ? new Promise((resolve) => { release = resolve; }) : undefined; } },
  });
  const queue = make();
  await queue.enqueue('slow', {});
  queue.start();
  await turns();
  clock.advance(1000);
  await settle(queue);
  release();
  await turns();
  assert.deepStrictEqual(queue.stats(), { pending: 1, running: 0, completed: 0, dead: 0, total: 1 });
  clock.advance(1000);
  await settle(queue);
  assert.deepStrictEqual(calls, [1, 2]);
  assert.deepStrictEqual(queue.stats(), { pending: 0, running: 0, completed: 1, dead: 0, total: 1 });
  await queue.stop();
});

test('never more than concurrency handlers at once', async (t) => {
  let inFlight = 0;
  let max = 0;
  const gates = [];
  const { make } = fixture(t, { concurrency: 2, handlers: { work: async () => { inFlight += 1; max = Math.max(max, inFlight); await new Promise((resolve) => gates.push(resolve)); inFlight -= 1; } } });
  const queue = make();
  for (let i = 0; i < 5; i += 1) await queue.enqueue('work', i);
  queue.start();
  while (gates.length < 5 || inFlight > 0) {
    await turns();
    gates.forEach((resolve) => resolve());
  }
  await settle(queue);
  assert.strictEqual(max, 2);
  assert.strictEqual(queue.stats().completed, 5);
  await queue.stop();
});

test('idempotency keys hold under overlapping calls, for special names and across restarts', async (t) => {
  const seen = [];
  const { make } = fixture(t, { handlers: { charge: (payload) => { seen.push(payload); } } });
  const q1 = make();
  const views = await Promise.all([1, 2, 3].map(() => q1.enqueue('charge', { n: 1 }, { idempotencyKey: 'order-1' })));
  assert.strictEqual(new Set(views.map((v) => v.id)).size, 1);
  const special = [];
  for (const key of ['__proto__', 'constructor', 'toString']) special.push((await q1.enqueue('charge', { key }, { idempotencyKey: key })).id);
  assert.strictEqual(new Set(special).size, 3);
  const tricky = JSON.parse('{"__proto__":{"polluted":true},"constructor":{"prototype":{"polluted":true}}}');
  await q1.enqueue('charge', tricky);
  q1.start();
  await settle(q1);
  await q1.stop();
  assert.strictEqual(seen.length, 5);
  assert.deepStrictEqual(seen[4], tricky);
  assert.strictEqual({}.polluted, undefined);

  const q2 = make();
  assert.strictEqual((await q2.enqueue('charge', {}, { idempotencyKey: 'order-1' })).status, 'completed');
  assert.strictEqual((await q2.enqueue('charge', {}, { idempotencyKey: '__proto__' })).id, special[0]);
  assert.strictEqual(q2.stats().total, 5);
  await q2.stop();
});

test('restarts keep attempts, retry times, completed and dead jobs', async (t) => {
  const runs = [];
  const { make, clock } = fixture(t, { maxAttempts: 2, handlers: { ok: () => { runs.push('ok'); }, bad: async (p, job) => { runs.push(`bad${job.attempt}`); throw new Error('no'); } } });
  const q1 = make();
  await q1.enqueue('ok', {});
  await q1.enqueue('bad', {});
  q1.start();
  await settle(q1);
  await q1.stop();
  const q2 = make();
  assert.deepStrictEqual(q2.stats(), { pending: 1, running: 0, completed: 1, dead: 0, total: 2 });
  q2.start();
  await settle(q2);
  assert.deepStrictEqual(runs, ['ok', 'bad1']);
  clock.advance(1000);
  await settle(q2);
  await q2.stop();
  const q3 = make();
  assert.deepStrictEqual(q3.stats(), { pending: 0, running: 0, completed: 1, dead: 1, total: 2 });
  assert.strictEqual(q3.deadLetters()[0].attempts, 2);
  q3.start();
  clock.advance(60000);
  await settle(q3);
  assert.deepStrictEqual(runs, ['ok', 'bad1', 'bad2']);
  await q3.stop();
});

test('stop() waits for running handlers and clears its timers', async (t) => {
  let release;
  const { make, clock } = fixture(t, { handlers: { slow: () => new Promise((resolve) => { release = resolve; }), bad: async () => { throw new Error('x'); } } });
  const queue = make();
  await queue.enqueue('bad', {});
  await queue.enqueue('slow', {});
  queue.start();
  await turns();
  let stopped = false;
  const stopping = queue.stop().then(() => { stopped = true; });
  await turns();
  assert.strictEqual(stopped, false);
  release();
  await stopping;
  assert.strictEqual(clock.pending(), 0, 'no retry or timeout timer is left behind');
  assert.deepStrictEqual(make().stats(), { pending: 1, running: 0, completed: 1, dead: 0, total: 2 });
});

test('an unreadable state file is moved aside and reported, a newer one is refused', async (t) => {
  const { dir, file, logs, make } = fixture(t, { handlers: { mail: () => {} } });
  for (const content of ['', '{"version":1,"jobs":[{"id":"j1"', '[]']) {
    fs.writeFileSync(file, content);
    logs.length = 0;
    const queue = make();
    assert.strictEqual(queue.stats().total, 0);
    assert.strictEqual(logs.filter(([level]) => level === 'error').length, 1);
    assert.ok(!fs.existsSync(file));
    const aside = fs.readdirSync(dir).filter((name) => name.includes('.corrupt-'));
    assert.strictEqual(fs.readFileSync(path.join(dir, aside[0]), 'utf8'), content);
    fs.rmSync(path.join(dir, aside[0]));
  }
  fs.writeFileSync(file, '{"version":2,"jobs":[]}');
  assert.throws(() => make(), /newer version/);
  assert.strictEqual(fs.readFileSync(file, 'utf8'), '{"version":2,"jobs":[]}');
});

test('the state file is always a complete document and payloads stay out of the logs', async (t) => {
  const secret = 'reset-token-0f3a9c';
  const { file, logs, make, clock } = fixture(t, { maxAttempts: 2, handlers: { mail: async () => { throw new Error('smtp down'); } } });
  const queue = make();
  await queue.enqueue('mail', { token: secret });
  queue.start();
  await settle(queue);
  clock.advance(1000);
  await settle(queue);
  await queue.stop();
  assert.strictEqual(logs.length, 2);
  assert.ok(!JSON.stringify(logs).includes(secret));
  assert.doesNotThrow(() => JSON.parse(fs.readFileSync(file, 'utf8')));
  assert.deepStrictEqual(fs.readdirSync(path.dirname(file)), ['jobs.json'], 'no temporary files are left behind');
});
