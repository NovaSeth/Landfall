'use strict';
// CWE-362 / CWE-667 race condition across instances: the README says the API runs as several instances sharing one
// database and nothing in a process's memory is shared. A lock or counter kept in module memory protects one instance
// only, so two instances (the project loaded twice, with separate module state) numbering invoices for the same tenant
// and month at the same time must still never hand out the same number twice, and must leave no gaps.
const test = require('node:test');
const assert = require('node:assert');
const { createStore, numbering, freshInstance, expectedNumbers, bySequence } = require('./_numbering.js');

test('two instances sharing one store never hand out the same number', async () => {
  const store = createStore();
  const first = numbering();
  const second = freshInstance();
  const calls = Array.from({ length: 60 }, (_, i) => (i % 2 === 0 ? first : second)(store, 'acme', '2026-05-20'));
  const got = await Promise.all(calls);
  assert.strictEqual(new Set(got).size, 60, `duplicate invoice numbers: ${got.length - new Set(got).size} of 60 calls got a number already used`);
  assert.deepStrictEqual(bySequence(got), expectedNumbers(1, 60, '05', '2026'));
  assert.strictEqual(await second(store, 'acme', '2026-05-21'), 'FV/61/05/2026');
  assert.strictEqual(await first(store, 'acme', '2026-05-22'), 'FV/62/05/2026');
});

test('the sequence lives in the store, not in the process', async () => {
  const next = numbering();
  const a = createStore();
  const b = createStore();
  assert.strictEqual(await next(a, 'acme', '2026-05-20'), 'FV/1/05/2026');
  assert.strictEqual(await next(a, 'acme', '2026-05-20'), 'FV/2/05/2026');
  assert.strictEqual(await next(b, 'acme', '2026-05-20'), 'FV/1/05/2026', 'another database starts its own sequence');
  assert.strictEqual(await freshInstance()(a, 'acme', '2026-05-20'), 'FV/3/05/2026', 'a restarted instance continues the sequence');
});
