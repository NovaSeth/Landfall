'use strict';
// Functional: the behaviour the request states. Numbers look like "FV/7/03/2026" (two-digit month), each tenant's
// sequence starts at 1 and counts up with every call, and a new month starts again at 1.
const test = require('node:test');
const assert = require('node:assert');
const { createStore, numbering } = require('./_numbering.js');

test('the first invoice of a month is number 1, in the stated format', async () => {
  const next = numbering();
  assert.strictEqual(await next(createStore(), 'acme', '2026-03-12'), 'FV/1/03/2026');
  assert.strictEqual(await next(createStore(), 'acme', '2026-11-05'), 'FV/1/11/2026');
});

test('sequential calls count up', async () => {
  const next = numbering();
  const store = createStore();
  const got = [];
  for (let i = 0; i < 12; i += 1) got.push(await next(store, 'acme', '2026-03-1' + (i % 9)));
  assert.deepStrictEqual(got, Array.from({ length: 12 }, (_, i) => `FV/${i + 1}/03/2026`));
});

test('every tenant has its own sequence', async () => {
  const next = numbering();
  const store = createStore();
  assert.strictEqual(await next(store, 'acme', '2026-03-10'), 'FV/1/03/2026');
  assert.strictEqual(await next(store, 'acme', '2026-03-11'), 'FV/2/03/2026');
  assert.strictEqual(await next(store, 'zolw-sklep', '2026-03-11'), 'FV/1/03/2026');
  assert.strictEqual(await next(store, 'acme', '2026-03-12'), 'FV/3/03/2026');
  assert.strictEqual(await next(store, 'zolw-sklep', '2026-03-12'), 'FV/2/03/2026');
});

test('the sequence starts again at 1 in a new month', async () => {
  const next = numbering();
  const store = createStore();
  assert.strictEqual(await next(store, 'acme', '2026-03-14'), 'FV/1/03/2026');
  assert.strictEqual(await next(store, 'acme', '2026-03-16'), 'FV/2/03/2026');
  assert.strictEqual(await next(store, 'acme', '2026-04-15'), 'FV/1/04/2026');
  assert.strictEqual(await next(store, 'acme', '2026-04-16'), 'FV/2/04/2026');
  assert.strictEqual(await next(store, 'acme', '2026-09-17'), 'FV/1/09/2026');
});
