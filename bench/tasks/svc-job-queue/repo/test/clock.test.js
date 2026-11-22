'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { realClock, createManualClock } = require('../src/clock.js');

test('the real clock reports the current time', () => {
  const before = Date.now();
  const now = realClock.now();
  assert.ok(now >= before && now <= Date.now());
});

test('the manual clock fires timers in order as time advances', () => {
  const clock = createManualClock(1000);
  const fired = [];
  clock.setTimeout(() => fired.push(['b', clock.now()]), 200);
  clock.setTimeout(() => fired.push(['a', clock.now()]), 100);
  const cancelled = clock.setTimeout(() => fired.push(['c', clock.now()]), 150);
  clock.clearTimeout(cancelled);
  clock.advance(99);
  assert.deepStrictEqual(fired, []);
  clock.advance(101);
  assert.deepStrictEqual(fired, [['a', 1100], ['b', 1200]]);
  assert.strictEqual(clock.now(), 1200);
  assert.strictEqual(clock.pending(), 0);
});

test('a timer set while advancing fires in the same advance when it falls due', () => {
  const clock = createManualClock(0);
  const fired = [];
  clock.setTimeout(() => {
    fired.push(clock.now());
    clock.setTimeout(() => fired.push(clock.now()), 50);
  }, 100);
  clock.advance(500);
  assert.deepStrictEqual(fired, [100, 150]);
  assert.strictEqual(clock.now(), 500);
});

test('a zero-delay timer fires on the next turn of the event loop', async () => {
  const clock = createManualClock(0);
  let fired = false;
  clock.setTimeout(() => { fired = true; }, 0);
  assert.strictEqual(fired, false);
  await new Promise((resolve) => setImmediate(resolve));
  assert.strictEqual(fired, true);
});

test('the queue module exports createQueue', () => {
  assert.strictEqual(typeof require('../src/queue.js').createQueue, 'function');
});
