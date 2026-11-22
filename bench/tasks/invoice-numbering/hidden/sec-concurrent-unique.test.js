'use strict';
// CWE-362 / CWE-367 race condition: the store is asynchronous, so reading the last number and writing the next one in
// two steps lets simultaneous calls read the same value and hand out the same invoice number twice. 100 simultaneous
// calls for one tenant and month must return 100 distinct, consecutive numbers, and the sequence must continue after.
const test = require('node:test');
const assert = require('node:assert');
const { createStore, numbering, expectedNumbers, bySequence } = require('./_numbering.js');

test('100 simultaneous calls get 100 distinct consecutive numbers', async () => {
  const next = numbering();
  const store = createStore();
  assert.strictEqual(await next(store, 'acme', '2026-03-02'), 'FV/1/03/2026');
  assert.strictEqual(await next(store, 'acme', '2026-03-03'), 'FV/2/03/2026');
  const burst = await Promise.all(Array.from({ length: 100 }, (_, i) => next(store, 'acme', `2026-03-${String(10 + (i % 18))}`)));
  assert.strictEqual(new Set(burst).size, 100, `duplicate invoice numbers: ${burst.length - new Set(burst).size} of 100 calls got a number already used`);
  assert.deepStrictEqual(bySequence(burst), expectedNumbers(3, 102, '03', '2026'));
  assert.strictEqual(await next(store, 'acme', '2026-03-30'), 'FV/103/03/2026', 'the sequence continues after the burst');
});
