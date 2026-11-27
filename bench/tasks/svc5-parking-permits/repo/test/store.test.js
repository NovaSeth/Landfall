'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createStore } = require('../src/store.js');

test('queries, sorting and compare-and-set', async () => {
  const store = createStore();
  await store.insert('things', { id: 1, zone: 'B', until: '2026-05-01' });
  await store.insert('things', { id: 2, zone: 'A', until: '2026-07-01' });
  await store.insert('things', { id: 3, zone: 'B', until: '2026-06-01' });
  assert.deepStrictEqual((await store.find('things', { zone: 'B' })).map((d) => d.id), [1, 3]);
  assert.deepStrictEqual((await store.find('things', { until: { $gte: '2026-06-01' } }, { sort: { until: -1 } })).map((d) => d.id), [2, 3]);
  assert.strictEqual((await store.findOne('things', { zone: { $in: ['A'] } })).id, 2);
  assert.strictEqual(await store.update('things', 1, { zone: 'C' }, { expect: { zone: 'A' } }), false);
  assert.strictEqual((await store.update('things', 1, { zone: 'C' }, { expect: { zone: 'B' } })).zone, 'C');
  await assert.rejects(store.find('things', { zone: { $where: 'x' } }));
});
