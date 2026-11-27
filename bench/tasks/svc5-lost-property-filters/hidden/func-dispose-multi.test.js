'use strict';
// The same cause in disposal: repeated stations and categories select every matching item.
const test = require('node:test');
const assert = require('node:assert');
const { withService, waitFor, settle } = require('./_lp.js');

test('disposal honours repeated stations and categories', async () => {
  await withService(async ({ call, lee, store, truth }) => {
    const res = await call('POST', '/items/dispose?olderThan=100&station=KGX&station=LDS&category=bags&category=umbrellas', lee);
    assert.strictEqual(res.status, 200, res.text);
    const byDescription = (d) => truth.items.find((i) => i.description === d).id;
    const expected = [byDescription('KGX old golf umbrella'), byDescription('KGX old holdall'), byDescription('LDS old suitcase')];
    assert.strictEqual(res.json.disposed, 3, res.text);
    assert.deepStrictEqual(res.json.ids, expected);
    // The store may be updated after the answer: wait (bounded) for it, then let pending work finish.
    const done = await waitFor(async () => (await Promise.all(expected.map((id) => store.get(id)))).every((i) => i.status === 'disposed'));
    assert.ok(done, `${expected.join(', ')} were not all disposed of in the store`);
    await settle(store);
    assert.strictEqual((await store.get(byDescription('KGX old phone'))).status, 'held', 'phones were not asked for');
  });
});
